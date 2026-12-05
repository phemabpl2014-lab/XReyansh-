import * as THREE from 'three';
import { CityTextures } from './textures';

/**
 * Composite 12+ part PBR Spider-Car Rig grounded at y = 0, facing +Z.
 */
export class SpiderCarRig {
  public readonly root: THREE.Group;
  public readonly bodyGroup: THREE.Group;
  public readonly contactShadow: THREE.Mesh;

  private wheelSpinners: THREE.Group[] = [];
  private frontSteerPivots: THREE.Group[] = [];
  private flameL: THREE.Mesh;
  private flameR: THREE.Mesh;
  private pilotNode: THREE.Mesh;
  private disposables: { dispose: () => void }[] = [];

  private wheelAngle = 0;

  constructor(textures: CityTextures) {
    const track = <T extends { dispose: () => void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };

    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    // High-contrast PBR Materials (roughness spread >= 0.6)
    const paintRedMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xd91c2a,
        roughness: 0.2,
        metalness: 0.35,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      })
    );
    const carbonMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x11151d,
        roughness: 0.62,
        metalness: 0.22,
      })
    );
    const alloyMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.24,
        metalness: 0.88,
      })
    );
    const tireMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x16181d,
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    const canopyMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f172a,
        roughness: 0.08,
        metalness: 0.15,
        transparent: true,
        opacity: 0.56,
        clearcoat: 1.0,
      })
    );
    const headlightMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      })
    );
    const tailLightMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfca5a5,
        emissive: 0xef4444,
        emissiveIntensity: 2.4,
        roughness: 0.18,
      })
    );
    const crestGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfef2f2,
        emissive: 0xef4444,
        emissiveIntensity: 1.4,
        roughness: 0.25,
      })
    );
    const flameMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.82,
      })
    );

    // Lower Carbon Chassis Floor & Front Splitter (y = 0.28)
    const chassisFloor = new THREE.Mesh(track(new THREE.BoxGeometry(2.14, 0.22, 4.72)), carbonMat);
    chassisFloor.position.set(0, 0.34, 0);
    chassisFloor.castShadow = true;
    this.bodyGroup.add(chassisFloor);

    const frontSplitter = new THREE.Mesh(track(new THREE.BoxGeometry(2.26, 0.08, 0.65)), carbonMat);
    frontSplitter.position.set(0, 0.24, 2.24);
    this.bodyGroup.add(frontSplitter);

    // Sculpted Crimson Main Body Hull
    const mainHull = new THREE.Mesh(track(new THREE.BoxGeometry(2.08, 0.52, 4.38)), paintRedMat);
    mainHull.position.set(0, 0.66, -0.02);
    mainHull.castShadow = true;
    this.bodyGroup.add(mainHull);

    // Sloped Hood Wedge
    const hood = new THREE.Mesh(track(new THREE.BoxGeometry(1.76, 0.22, 1.65)), paintRedMat);
    hood.position.set(0, 0.82, 1.38);
    hood.rotation.x = 0.14;
    hood.castShadow = true;
    this.bodyGroup.add(hood);

    // Glowing Spider Crest on Hood
    const hoodCrest = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.24, 0)), crestGlowMat);
    hoodCrest.position.set(0, 0.94, 1.45);
    hoodCrest.scale.set(0.85, 0.18, 1.35);
    this.bodyGroup.add(hoodCrest);

    // Wheel Arch Fenders (4)
    const fenderGeo = track(new THREE.BoxGeometry(0.32, 0.36, 0.98));
    const fenderCoords: [number, number, number][] = [
      [-1.02, 0.62, 1.46],
      [1.02, 0.62, 1.46],
      [-1.04, 0.65, -1.46],
      [1.04, 0.65, -1.46],
    ];
    fenderCoords.forEach(([fx, fy, fz]) => {
      const f = new THREE.Mesh(fenderGeo, paintRedMat);
      f.position.set(fx, fy, fz);
      f.castShadow = true;
      this.bodyGroup.add(f);
    });

    // Cockpit Tub + Pilot Helmet Silhouette + Canopy Bubble
    const cockpitRim = new THREE.Mesh(track(new THREE.BoxGeometry(1.56, 0.26, 1.85)), carbonMat);
    cockpitRim.position.set(0, 0.98, -0.18);
    this.bodyGroup.add(cockpitRim);

    this.pilotNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.18, 12, 10)), paintRedMat);
    this.pilotNode.position.set(0, 1.15, -0.15);
    this.pilotNode.visible = false;
    this.bodyGroup.add(this.pilotNode);

    const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(1.48, 0.44, 1.9)), canopyMat);
    canopy.position.set(0, 1.18, -0.2);
    this.bodyGroup.add(canopy);

    // Side Air Intakes
    const intakeGeo = track(new THREE.BoxGeometry(0.14, 0.34, 1.25));
    const intakeL = new THREE.Mesh(intakeGeo, carbonMat);
    intakeL.position.set(-1.08, 0.66, 0);
    const intakeR = new THREE.Mesh(intakeGeo, carbonMat);
    intakeR.position.set(1.08, 0.66, 0);
    this.bodyGroup.add(intakeL, intakeR);

    // GT Rear Wing + Twin Pylons
    const pylonGeo = track(new THREE.BoxGeometry(0.08, 0.44, 0.28));
    const pylonL = new THREE.Mesh(pylonGeo, alloyMat);
    pylonL.position.set(-0.62, 1.1, -2.05);
    const pylonR = new THREE.Mesh(pylonGeo, alloyMat);
    pylonR.position.set(0.62, 1.1, -2.05);
    const wingBlade = new THREE.Mesh(track(new THREE.BoxGeometry(2.28, 0.08, 0.44)), carbonMat);
    wingBlade.position.set(0, 1.32, -2.12);
    wingBlade.rotation.x = -0.12;
    wingBlade.castShadow = true;
    this.bodyGroup.add(pylonL, pylonR, wingBlade);

    // Quad LED Headlights (+Z front)
    const headGeo = track(new THREE.BoxGeometry(0.42, 0.1, 0.08));
    const headL = new THREE.Mesh(headGeo, headlightMat);
    headL.position.set(-0.68, 0.66, 2.24);
    const headR = new THREE.Mesh(headGeo, headlightMat);
    headR.position.set(0.68, 0.66, 2.24);
    this.bodyGroup.add(headL, headR);

    // Full-Width Crimson Tail Light Bar (-Z rear)
    const tailBar = new THREE.Mesh(track(new THREE.BoxGeometry(1.92, 0.12, 0.08)), tailLightMat);
    tailBar.position.set(0, 0.72, -2.23);
    this.bodyGroup.add(tailBar);

    // Dual Exhaust Pipes & Boost Flames (-Z rear)
    const pipeGeo = track(new THREE.CylinderGeometry(0.11, 0.12, 0.26, 12));
    pipeGeo.rotateX(Math.PI / 2);
    const pipeL = new THREE.Mesh(pipeGeo, alloyMat);
    pipeL.position.set(-0.46, 0.38, -2.32);
    const pipeR = new THREE.Mesh(pipeGeo, alloyMat);
    pipeR.position.set(0.46, 0.38, -2.32);

    const flameGeo = track(new THREE.ConeGeometry(0.13, 0.95, 10));
    flameGeo.rotateX(-Math.PI / 2);
    this.flameL = new THREE.Mesh(flameGeo, flameMat);
    this.flameL.position.set(-0.46, 0.38, -2.85);
    this.flameL.visible = false;
    this.flameR = new THREE.Mesh(flameGeo, flameMat);
    this.flameR.position.set(0.46, 0.38, -2.85);
    this.flameR.visible = false;
    this.bodyGroup.add(pipeL, pipeR, this.flameL, this.flameR);

    // 4 Composite Wheels (radius 0.42 => center at y = 0.42 touches y = 0)
    const tireGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 0.32, 18));
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = track(new THREE.CylinderGeometry(0.25, 0.25, 0.34, 12));
    rimGeo.rotateZ(Math.PI / 2);
    const hubGeo = track(new THREE.CylinderGeometry(0.09, 0.09, 0.36, 8));
    hubGeo.rotateZ(Math.PI / 2);

    const wheelConfigs: { x: number; z: number; front: boolean }[] = [
      { x: -1.06, z: 1.46, front: true },
      { x: 1.06, z: 1.46, front: true },
      { x: -1.08, z: -1.46, front: false },
      { x: 1.08, z: -1.46, front: false },
    ];

    wheelConfigs.forEach((wc) => {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wc.x, 0.42, wc.z);

      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, alloyMat);
      const hub = new THREE.Mesh(hubGeo, paintRedMat);
      spinGroup.add(tire, rim, hub);
      steerPivot.add(spinGroup);

      this.root.add(steerPivot);
      this.wheelSpinners.push(spinGroup);
      if (wc.front) {
        this.frontSteerPivots.push(steerPivot);
      }
    });

    // Contact shadow
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.56,
      })
    );
    this.contactShadow = new THREE.Mesh(track(new THREE.PlaneGeometry(3.4, 5.8)), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.03;
    this.root.add(this.contactShadow);
  }

  public updateVisuals(
    dt: number,
    speedForward: number,
    steerInput: number,
    boosting: boolean,
    hasDriver: boolean
  ): void {
    this.pilotNode.visible = hasDriver;

    // Spin wheels proportionally to speed / radius (0.42m)
    this.wheelAngle += (speedForward / 0.42) * dt;
    for (let i = 0; i < this.wheelSpinners.length; i++) {
      this.wheelSpinners[i].rotation.x = this.wheelAngle;
    }

    const targetSteer = THREE.MathUtils.clamp(-steerInput * 0.42, -0.45, 0.45);
    for (let i = 0; i < this.frontSteerPivots.length; i++) {
      this.frontSteerPivots[i].rotation.y = THREE.MathUtils.lerp(
        this.frontSteerPivots[i].rotation.y,
        targetSteer,
        1 - Math.exp(-12 * dt)
      );
    }

    // Subtle chassis pitch/roll suspension feel
    const targetRoll = THREE.MathUtils.clamp(steerInput * (Math.abs(speedForward) / 40) * 0.07, -0.09, 0.09);
    this.bodyGroup.rotation.z = THREE.MathUtils.lerp(this.bodyGroup.rotation.z, targetRoll, 1 - Math.exp(-10 * dt));

    // Exhaust boost flames
    const showFlames = boosting && Math.abs(speedForward) > 4;
    this.flameL.visible = showFlames;
    this.flameR.visible = showFlames;
    if (showFlames) {
      const flick = 0.85 + Math.sin(performance.now() * 0.04) * 0.28;
      this.flameL.scale.set(1, 1, flick);
      this.flameR.scale.set(1, 1, flick);
    }
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}

/**
 * Composite 12+ part PBR Spider-Jet Rig grounded at y = 0, facing +Z.
 */
export class SpiderJetRig {
  public readonly root: THREE.Group;
  public readonly airframe: THREE.Group;
  public readonly contactShadow: THREE.Mesh;

  private flameL: THREE.Mesh;
  private flameR: THREE.Mesh;
  private beaconLight: THREE.Mesh;
  private pilotNode: THREE.Mesh;
  private disposables: { dispose: () => void }[] = [];

  constructor(textures: CityTextures) {
    const track = <T extends { dispose: () => void }>(item: T): T => {
      this.disposables.push(item);
      return item;
    };

    this.root = new THREE.Group();
    this.airframe = new THREE.Group();
    this.root.add(this.airframe);

    const hullCarbonMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x151b26,
        roughness: 0.48,
        metalness: 0.45,
      })
    );
    const crimsonWingMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xd91c2a,
        roughness: 0.22,
        metalness: 0.35,
        clearcoat: 0.9,
        clearcoatRoughness: 0.1,
      })
    );
    const titaniumMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.24,
        metalness: 0.88,
      })
    );
    const canopyMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.06,
        metalness: 0.1,
        transparent: true,
        opacity: 0.5,
        clearcoat: 1.0,
      })
    );
    const cyanGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x22d3ee,
        emissive: 0x06b6d4,
        emissiveIntensity: 2.0,
        roughness: 0.18,
      })
    );
    const burnerMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
      })
    );

    // Landing Skids (touch y = 0 cleanly)
    const skidGeo = track(new THREE.BoxGeometry(0.18, 0.12, 3.6));
    const strutGeo = track(new THREE.BoxGeometry(0.12, 0.58, 0.18));
    [-1.15, 1.15].forEach((sx) => {
      const skid = new THREE.Mesh(skidGeo, titaniumMat);
      skid.position.set(sx, 0.06, 0.2);
      const strutF = new THREE.Mesh(strutGeo, titaniumMat);
      strutF.position.set(sx, 0.38, 1.2);
      strutF.rotation.z = sx < 0 ? -0.22 : 0.22;
      const strutR = new THREE.Mesh(strutGeo, titaniumMat);
      strutR.position.set(sx, 0.38, -0.85);
      strutR.rotation.z = sx < 0 ? -0.22 : 0.22;
      this.airframe.add(skid, strutF, strutR);
    });
    const noseSkid = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.12, 0.9)), titaniumMat);
    noseSkid.position.set(0, 0.06, 2.55);
    const noseStrut = new THREE.Mesh(strutGeo, titaniumMat);
    noseStrut.position.set(0, 0.38, 2.55);
    this.airframe.add(noseSkid, noseStrut);

    // Central Fuselage Spine (y = 0.96)
    const fuselage = new THREE.Mesh(track(new THREE.BoxGeometry(1.52, 0.72, 5.4)), hullCarbonMat);
    fuselage.position.set(0, 0.98, 0.1);
    fuselage.castShadow = true;
    this.airframe.add(fuselage);

    // Tapered Nose Cone (+Z forward)
    const noseGeo = track(new THREE.ConeGeometry(0.68, 2.4, 8));
    noseGeo.rotateX(Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, crimsonWingMat);
    nose.position.set(0, 0.94, 3.9);
    nose.scale.set(1.0, 0.65, 1.0);
    nose.castShadow = true;
    this.airframe.add(nose);

    // Swept Delta Main Wings (Composite Left/Right Blades + Crimson Tips)
    const wingGeo = track(new THREE.BoxGeometry(3.2, 0.12, 2.2));
    const wingL = new THREE.Mesh(wingGeo, hullCarbonMat);
    wingL.position.set(-2.1, 0.92, -0.25);
    wingL.rotation.y = 0.38;
    wingL.castShadow = true;

    const wingR = new THREE.Mesh(wingGeo, hullCarbonMat);
    wingR.position.set(2.1, 0.92, -0.25);
    wingR.rotation.y = -0.38;
    wingR.castShadow = true;

    const tipGeo = track(new THREE.BoxGeometry(1.1, 0.14, 1.45));
    const tipL = new THREE.Mesh(tipGeo, crimsonWingMat);
    tipL.position.set(-3.45, 0.94, -0.82);
    tipL.rotation.y = 0.38;
    const tipR = new THREE.Mesh(tipGeo, crimsonWingMat);
    tipR.position.set(3.45, 0.94, -0.82);
    tipR.rotation.y = -0.38;
    this.airframe.add(wingL, wingR, tipL, tipR);

    // Wingtip Nav Beacons
    const navGeo = track(new THREE.SphereGeometry(0.12, 8, 8));
    const navL = new THREE.Mesh(navGeo, cyanGlowMat);
    navL.position.set(-3.9, 0.98, -1.05);
    const navR = new THREE.Mesh(navGeo, cyanGlowMat);
    navR.position.set(3.9, 0.98, -1.05);
    this.airframe.add(navL, navR);

    // Twin Canted Vertical Tail Fins
    const tailGeo = track(new THREE.BoxGeometry(0.12, 1.35, 1.55));
    const tailL = new THREE.Mesh(tailGeo, crimsonWingMat);
    tailL.position.set(-1.15, 1.65, -2.0);
    tailL.rotation.z = 0.34;
    tailL.castShadow = true;
    const tailR = new THREE.Mesh(tailGeo, crimsonWingMat);
    tailR.position.set(1.15, 1.65, -2.0);
    tailR.rotation.z = -0.34;
    tailR.castShadow = true;
    this.airframe.add(tailL, tailR);

    // Cockpit Bubble Canopy + Pilot Mask
    this.pilotNode = new THREE.Mesh(track(new THREE.SphereGeometry(0.22, 10, 10)), crimsonWingMat);
    this.pilotNode.position.set(0, 1.48, 1.45);
    this.pilotNode.visible = false;
    this.airframe.add(this.pilotNode);

    const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(0.92, 0.54, 2.25)), canopyMat);
    canopy.position.set(0, 1.52, 1.35);
    this.airframe.add(canopy);

    // Dorsal Spider Emblem + Spine Beacon
    const dorsalCrest = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.32, 0)), cyanGlowMat);
    dorsalCrest.position.set(0, 1.4, -0.65);
    dorsalCrest.scale.set(0.95, 0.22, 1.4);
    this.beaconLight = dorsalCrest;
    this.airframe.add(dorsalCrest);

    // Twin Jet Thruster Nozzles & Afterburner Plumes (-Z rear)
    const nozzleGeo = track(new THREE.CylinderGeometry(0.34, 0.4, 0.72, 14));
    nozzleGeo.rotateX(Math.PI / 2);
    const nozzleL = new THREE.Mesh(nozzleGeo, titaniumMat);
    nozzleL.position.set(-0.56, 0.96, -2.75);
    const nozzleR = new THREE.Mesh(nozzleGeo, titaniumMat);
    nozzleR.position.set(0.56, 0.96, -2.75);

    const burnerRingGeo = track(new THREE.TorusGeometry(0.28, 0.05, 6, 16));
    const ringL = new THREE.Mesh(burnerRingGeo, cyanGlowMat);
    ringL.position.set(-0.56, 0.96, -3.1);
    const ringR = new THREE.Mesh(burnerRingGeo, cyanGlowMat);
    ringR.position.set(0.56, 0.96, -3.1);

    const flameGeo = track(new THREE.ConeGeometry(0.32, 2.6, 12));
    flameGeo.rotateX(-Math.PI / 2);
    this.flameL = new THREE.Mesh(flameGeo, burnerMat);
    this.flameL.position.set(-0.56, 0.96, -4.4);
    this.flameL.visible = false;
    this.flameR = new THREE.Mesh(flameGeo, burnerMat);
    this.flameR.position.set(0.56, 0.96, -4.4);
    this.flameR.visible = false;
    this.airframe.add(nozzleL, nozzleR, ringL, ringR, this.flameL, this.flameR);

    // Ground/pad contact shadow
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: textures.contactShadow,
        transparent: true,
        depthWrite: false,
        opacity: 0.52,
      })
    );
    this.contactShadow = new THREE.Mesh(track(new THREE.PlaneGeometry(7.2, 7.6)), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.03;
    this.root.add(this.contactShadow);
  }

  public updateVisuals(
    dt: number,
    speed: number,
    bankRad: number,
    pitchRad: number,
    boosting: boolean,
    inFlight: boolean,
    surfaceY: number
  ): void {
    this.pilotNode.visible = inFlight;

    const k = 1 - Math.exp(-10 * dt);
    this.airframe.rotation.z = THREE.MathUtils.lerp(this.airframe.rotation.z, bankRad, k);
    this.airframe.rotation.x = THREE.MathUtils.lerp(this.airframe.rotation.x, pitchRad, k);

    const showFlames = inFlight && (speed > 6 || boosting);
    this.flameL.visible = showFlames;
    this.flameR.visible = showFlames;
    if (showFlames) {
      const thrustScale = (boosting ? 1.55 : 0.85) + Math.sin(performance.now() * 0.05) * 0.22;
      this.flameL.scale.set(1, 1, thrustScale);
      this.flameR.scale.set(1, 1, thrustScale);
    }

    this.beaconLight.rotation.y += dt * (inFlight ? 3.2 : 1.1);

    const heightAbove = Math.max(0, this.root.position.y - surfaceY);
    this.contactShadow.position.y = surfaceY - this.root.position.y + 0.04;
    if (heightAbove > 45) {
      this.contactShadow.visible = false;
    } else {
      this.contactShadow.visible = true;
      const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
      const fade = 1 - heightAbove / 45;
      mat.opacity = 0.52 * fade * fade;
    }
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }
}
