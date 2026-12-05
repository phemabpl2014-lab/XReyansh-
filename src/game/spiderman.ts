import * as THREE from 'three';
import { SUIT_VARIANTS, SuitVariantId } from '../shared/multiplayer';
import type { HeroId } from '../shared/progression';
import { CityTextures } from './textures';

export interface SpiderManPoseInput {
  mode:
    | 'grounded'
    | 'sprinting'
    | 'swinging'
    | 'freefall'
    | 'diving'
    | 'wallrun'
    | 'perching'
    | 'zipping'
    | 'emote';
  speed: number;
  verticalVel: number;
  swingArm: 'left' | 'right';
  anchorLocalDir: THREE.Vector3; // direction from player to anchor in player-local space
  bankAngle: number;
  flipTimer: number;
  moveAmount: number;
  landTimer?: number;
  trickStyle?: number;
  emoteTimer?: number;
}

export class SpiderManRig {
  public readonly root: THREE.Group;
  public readonly bodyPivot: THREE.Group;
  public readonly leftWristAnchor: THREE.Object3D;
  public readonly rightWristAnchor: THREE.Object3D;
  public readonly contactShadow: THREE.Mesh;

  private matPrimary: THREE.MeshStandardMaterial;
  private matSecondary: THREE.MeshStandardMaterial;
  private matAccent: THREE.MeshStandardMaterial;
  private matEyes: THREE.MeshPhysicalMaterial;
  private matShooter: THREE.MeshStandardMaterial;
  private matVenomGlow: THREE.MeshBasicMaterial;

  private milesChevronGroup: THREE.Group;
  private venomAuraMeshes: THREE.Mesh[] = [];
  private currentSuit: SuitVariantId = 'classic';
  private currentHero: HeroId = 'peter';
  private venomBurst = 0;

  private pelvis: THREE.Group;
  private torso: THREE.Group;
  private head: THREE.Group;
  private leftShoulder: THREE.Group;
  private leftElbow: THREE.Group;
  private rightShoulder: THREE.Group;
  private rightElbow: THREE.Group;
  private leftHip: THREE.Group;
  private leftKnee: THREE.Group;
  private rightHip: THREE.Group;
  private rightKnee: THREE.Group;

  private runPhase = 0;

  constructor(textures: CityTextures, suit: SuitVariantId = 'classic', hero: HeroId = 'peter') {
    this.currentSuit = suit;
    this.currentHero = hero;
    this.root = new THREE.Group();
    this.bodyPivot = new THREE.Group();
    this.bodyPivot.position.y = 0.92; // hip height above ground-pivot (0,0,0)
    this.root.add(this.bodyPivot);

    // PBR Materials with micro-weave normal relief and >=0.25 roughness/metalness contrast
    this.matPrimary = new THREE.MeshStandardMaterial({
      map: textures.suitRed,
      normalMap: textures.suitNormal,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.52,
      metalness: 0.1,
    });
    this.matSecondary = new THREE.MeshStandardMaterial({
      map: textures.suitBlue,
      normalMap: textures.suitNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.72,
      metalness: 0.06,
    });
    this.matAccent = new THREE.MeshStandardMaterial({
      color: 0x151821,
      roughness: 0.36,
      metalness: 0.28,
    });
    this.matEyes = new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      emissive: 0xdbeafe,
      emissiveIntensity: 0.22,
      roughness: 0.12,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    this.matShooter = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.22,
      metalness: 0.88,
    });
    this.matVenomGlow = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const matRed = this.matPrimary;
    const matBlue = this.matSecondary;
    const matBlack = this.matAccent;
    const matEyes = this.matEyes;
    const matShooter = this.matShooter;

    // Pelvis (root of articulated hierarchy)
    this.pelvis = new THREE.Group();
    this.bodyPivot.add(this.pelvis);

    const pelvisMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.125, 0.18, 12), matBlue);
    pelvisMesh.castShadow = true;
    this.pelvis.add(pelvisMesh);

    const beltAccent = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.045, 12), matRed);
    beltAccent.position.y = 0.08;
    beltAccent.castShadow = true;
    this.pelvis.add(beltAccent);

    // Torso
    this.torso = new THREE.Group();
    this.torso.position.y = 0.1;
    this.pelvis.add(this.torso);

    const ribcage = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.14, 0.38, 14), matRed);
    ribcage.position.y = 0.22;
    ribcage.scale.set(1.05, 1, 0.76);
    ribcage.castShadow = true;
    this.torso.add(ribcage);

    // Blue side waist panels
    const sidePanelGeo = new THREE.BoxGeometry(0.08, 0.24, 0.21);
    const leftSide = new THREE.Mesh(sidePanelGeo, matBlue);
    leftSide.position.set(-0.145, 0.14, 0);
    leftSide.rotation.z = 0.14;
    this.torso.add(leftSide);

    const rightSide = new THREE.Mesh(sidePanelGeo, matBlue);
    rightSide.position.set(0.145, 0.14, 0);
    rightSide.rotation.z = -0.14;
    this.torso.add(rightSide);

    // Chest Spider Emblem (composite raised detail)
    const emblemCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), matBlack);
    emblemCore.position.set(0, 0.25, 0.145);
    emblemCore.scale.set(0.75, 1.35, 0.45);
    this.torso.add(emblemCore);

    const backEmblem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), matBlack);
    backEmblem.position.set(0, 0.26, -0.14);
    backEmblem.scale.set(1.0, 1.25, 0.4);
    this.torso.add(backEmblem);

    // Miles Morales Signature V-Chevron Shoulder & Chest Trim
    this.milesChevronGroup = new THREE.Group();
    const chevronGeo = new THREE.BoxGeometry(0.16, 0.04, 0.26);
    const leftChevron = new THREE.Mesh(chevronGeo, matRed);
    leftChevron.position.set(-0.11, 0.33, 0.02);
    leftChevron.rotation.z = -0.52;
    const rightChevron = new THREE.Mesh(chevronGeo, matRed);
    rightChevron.position.set(0.11, 0.33, 0.02);
    rightChevron.rotation.z = 0.52;
    const collarTrim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.018, 6, 16), matRed);
    collarTrim.rotation.x = Math.PI / 2;
    collarTrim.position.set(0, 0.41, 0.01);
    this.milesChevronGroup.add(leftChevron, rightChevron, collarTrim);
    this.torso.add(this.milesChevronGroup);

    // Head & Mask
    this.head = new THREE.Group();
    this.head.position.set(0, 0.46, 0.01);
    this.torso.add(this.head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.1, 10), matRed);
    neck.position.y = -0.02;
    this.head.add(neck);

    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 14), matRed);
    cranium.position.y = 0.085;
    cranium.scale.set(0.92, 1.08, 1.0);
    cranium.castShadow = true;
    this.head.add(cranium);

    // Expressive angular Spider-Man eyes (frame + glossy lens)
    const makeEye = (side: -1 | 1) => {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.046, 0.095, 0.104);
      eyeGroup.rotation.y = side * 0.34;
      eyeGroup.rotation.z = side * -0.22;

      const rim = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.036, 0.022), matBlack);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.024, 0.026), matEyes);
      lens.position.z = 0.002;
      eyeGroup.add(rim, lens);
      return eyeGroup;
    };
    this.head.add(makeEye(-1), makeEye(1));

    // Arms helper
    const buildArm = (side: -1 | 1) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.24, 0.36, 0);
      this.torso.add(shoulder);

      const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), matRed);
      shoulderCap.castShadow = true;
      shoulder.add(shoulderCap);

      const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.048, 0.26, 10), matBlue);
      upperArm.position.y = -0.14;
      upperArm.castShadow = true;
      shoulder.add(upperArm);

      // Red shoulder stripe
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.052, 0.12, 10), matRed);
      stripe.position.y = -0.06;
      shoulder.add(stripe);

      const elbow = new THREE.Group();
      elbow.position.y = -0.27;
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.038, 0.25, 10), matRed);
      forearm.position.y = -0.12;
      forearm.castShadow = true;
      elbow.add(forearm);

      const shooter = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.044, 0.042, 10), matShooter);
      shooter.position.y = -0.21;
      elbow.add(shooter);

      // Bio-Electric Venom spark ring around forearm/wrist for Miles Morales
      const venomRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.056, 0.012, 6, 12),
        this.matVenomGlow
      );
      venomRing.rotation.x = Math.PI / 2;
      venomRing.position.y = -0.21;
      venomRing.visible = false;
      elbow.add(venomRing);
      this.venomAuraMeshes.push(venomRing);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), matRed);
      hand.position.y = -0.265;
      hand.scale.set(0.85, 1.15, 0.65);
      elbow.add(hand);

      const wristAnchor = new THREE.Object3D();
      wristAnchor.position.set(0, -0.24, 0.03);
      elbow.add(wristAnchor);

      return { shoulder, elbow, wristAnchor };
    };

    const leftArm = buildArm(-1);
    this.leftShoulder = leftArm.shoulder;
    this.leftElbow = leftArm.elbow;
    this.leftWristAnchor = leftArm.wristAnchor;

    const rightArm = buildArm(1);
    this.rightShoulder = rightArm.shoulder;
    this.rightElbow = rightArm.elbow;
    this.rightWristAnchor = rightArm.wristAnchor;

    // Legs helper
    const buildLeg = (side: -1 | 1) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.095, -0.06, 0);
      this.pelvis.add(hip);

      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.06, 0.4, 10), matBlue);
      thigh.position.y = -0.2;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.4;
      hip.add(knee);

      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.044, 0.38, 10), matRed);
      shin.position.y = -0.19;
      shin.castShadow = true;
      knee.add(shin);

      const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.054, 0.05, 10), matRed);
      bootCuff.position.y = -0.04;
      knee.add(bootCuff);

      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.065, 0.19), matRed);
      foot.position.set(0, -0.41, 0.045);
      foot.castShadow = true;
      knee.add(foot);

      return { hip, knee };
    };

    const leftLeg = buildLeg(-1);
    this.leftHip = leftLeg.hip;
    this.leftKnee = leftLeg.knee;

    const rightLeg = buildLeg(1);
    this.rightHip = rightLeg.hip;
    this.rightKnee = rightLeg.knee;

    // Radial contact shadow beneath Spider-Man
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.45,
    });
    this.contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), shadowMat);
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = 0.03;
    this.root.add(this.contactShadow);

    this.applyAppearance();
  }

  public updateContactShadow(surfaceY: number, playerY: number): void {
    const heightAbove = Math.max(0, playerY - surfaceY);
    const localY = surfaceY - playerY + 0.04;
    this.contactShadow.position.y = localY;
    const mat = this.contactShadow.material as THREE.MeshBasicMaterial;
    if (heightAbove > 18) {
      this.contactShadow.visible = false;
      return;
    }
    this.contactShadow.visible = true;
    const fade = 1 - heightAbove / 18;
    mat.opacity = 0.48 * fade * fade;
    const scale = 0.85 + heightAbove * 0.14;
    this.contactShadow.scale.set(scale, scale, 1);
  }

  public updatePose(dt: number, input: SpiderManPoseInput): void {
    const k = 1 - Math.exp(-13 * dt);
    const landTimer = input.landTimer ?? 0;
    const trickStyle = input.trickStyle ?? 0;
    const emoteTimer = input.emoteTimer ?? 0;

    if (this.venomBurst > 0) {
      this.venomBurst = Math.max(0, this.venomBurst - dt * 1.9);
    }
    const showVenom =
      this.currentHero === 'miles' &&
      (this.venomBurst > 0.04 ||
        input.mode === 'swinging' ||
        input.mode === 'wallrun' ||
        input.mode === 'zipping' ||
        input.mode === 'emote');
    for (let i = 0; i < this.venomAuraMeshes.length; i++) {
      const m = this.venomAuraMeshes[i];
      m.visible = showVenom;
      if (showVenom) {
        const pulse = Math.max(this.venomBurst, 0.35 + Math.sin(performance.now() * 0.018 + i) * 0.2);
        this.matVenomGlow.opacity = Math.min(0.95, pulse);
        const s = 1 + pulse * 0.45;
        m.scale.set(s, s, s);
      }
    }

    let targetBodyY = this.currentHero === 'miles' ? 0.89 : 0.92;
    let targetBodyRotX = 0;
    let targetBodyRotY = 0;
    let targetBodyRotZ = input.bankAngle;
    let targetTorsoX = 0;
    let targetHeadX = 0;
    let targetHeadY = 0;

    let lShX = 0, lShZ = 0.12, lElX = -0.18;
    let rShX = 0, rShZ = -0.12, rElX = -0.18;
    let lHipX = 0, lHipZ = 0.04, lKneeX = 0.08;
    let rHipX = 0, rHipZ = -0.04, rKneeX = 0.08;

    if (input.mode === 'zipping') {
      // Aerodynamic dual-arm Web-Zip launch pull
      targetBodyY = 0.96;
      targetBodyRotX = 0.85;
      targetTorsoX = 0.12;
      targetHeadX = -0.65;
      lShX = -2.65;
      lShZ = 0.18;
      lElX = -0.15;
      rShX = -2.65;
      rShZ = -0.18;
      rElX = -0.15;
      lHipX = -0.7;
      lKneeX = 1.25;
      rHipX = -0.35;
      rKneeX = 0.85;
    } else if (input.mode === 'swinging') {
      const pitchFromVert = THREE.MathUtils.clamp(-input.verticalVel * 0.025, -0.55, 0.65);
      targetBodyRotX = 0.35 + pitchFromVert;
      targetTorsoX = 0.2;
      targetHeadX = -0.35;

      const upReach = -2.55;
      const sideBias = THREE.MathUtils.clamp(input.anchorLocalDir.x * 0.7, -0.6, 0.6);
      if (input.swingArm === 'left') {
        lShX = upReach;
        lShZ = 0.25 + sideBias;
        lElX = -0.12;
        rShX = 0.65;
        rShZ = -0.45;
        rElX = -0.7;
      } else {
        rShX = upReach;
        rShZ = -0.25 + sideBias;
        rElX = -0.12;
        lShX = 0.65;
        lShZ = 0.45;
        lElX = -0.7;
      }

      lHipX = -0.85;
      lKneeX = 1.15;
      rHipX = -0.35;
      rKneeX = 0.75;
    } else if (input.mode === 'diving') {
      targetBodyRotX = 1.38;
      targetTorsoX = -0.12;
      targetHeadX = -0.75;
      lShX = 0.65;
      lShZ = 0.55;
      lElX = -0.25;
      rShX = 0.65;
      rShZ = -0.55;
      rElX = -0.25;
      lHipX = 0.18;
      lKneeX = 0.22;
      rHipX = 0.25;
      rKneeX = 0.3;
    } else if (input.mode === 'freefall') {
      if (input.flipTimer > 0) {
        const progress = 1 - Math.min(1, input.flipTimer / 0.55);
        if (trickStyle === 1) {
          // 360° Corkscrew twist
          targetBodyRotX = 0.32;
          targetBodyRotY = progress * Math.PI * 2;
          lShX = -1.6;
          lShZ = 0.55;
          lElX = -0.4;
          rShX = -1.6;
          rShZ = -0.55;
          rElX = -0.4;
          lHipX = -0.35;
          lKneeX = 0.6;
          rHipX = 0.2;
          rKneeX = 0.4;
        } else if (trickStyle === 2) {
          // Back-layout aerial flip
          targetBodyRotX = -progress * Math.PI * 2;
          lShX = -0.4;
          lShZ = 1.05;
          lElX = -0.25;
          rShX = -0.4;
          rShZ = -1.05;
          rElX = -0.25;
          lHipX = 0.15;
          lKneeX = 0.35;
          rHipX = 0.25;
          rKneeX = 0.45;
        } else {
          // Front tuck somersault
          targetBodyRotX = progress * Math.PI * 2;
          lHipX = -1.2;
          lKneeX = 1.65;
          rHipX = -1.2;
          rKneeX = 1.65;
          lShX = -0.8;
          lElX = -1.2;
          rShX = -0.8;
          rElX = -1.2;
        }
      } else {
        targetBodyRotX = THREE.MathUtils.clamp(-input.verticalVel * 0.02, -0.3, 0.55);
        targetTorsoX = 0.12;
        targetHeadX = -0.2;
        lShX = -1.1;
        lShZ = 0.65;
        lElX = -0.55;
        rShX = -0.9;
        rShZ = -0.65;
        rElX = -0.65;
        lHipX = -0.55;
        lKneeX = 0.95;
        rHipX = 0.25;
        rKneeX = 0.45;
      }
    } else if (input.mode === 'wallrun') {
      this.runPhase += dt * 15;
      const s = Math.sin(this.runPhase);
      targetBodyRotX = -0.22;
      targetTorsoX = 0.25;
      targetHeadX = -0.3;
      lShX = -1.4 + s * 0.9;
      lElX = -0.85;
      rShX = -1.4 - s * 0.9;
      rElX = -0.85;
      lHipX = -0.65 - s * 0.75;
      lKneeX = 0.95 + Math.max(0, s) * 0.5;
      rHipX = -0.65 + s * 0.75;
      rKneeX = 0.95 + Math.max(0, -s) * 0.5;
    } else if (landTimer > 0) {
      // Iconic 3-Point Superhero Landing Impact Crouch
      targetBodyY = 0.46;
      targetBodyRotX = 0.12;
      targetTorsoX = 0.78;
      targetHeadX = -0.72;
      rShX = -1.25;
      rShZ = -0.15;
      rElX = -0.15;
      lShX = 0.95;
      lShZ = 0.55;
      lElX = -0.45;
      lHipX = -1.55;
      lHipZ = 0.35;
      lKneeX = 2.05;
      rHipX = -1.15;
      rHipZ = -0.3;
      rKneeX = 1.9;
    } else if (input.mode === 'emote' || emoteTimer > 0) {
      // Spider-Hero Web-Thwip Salute / Victory Pose
      const wave = Math.sin(performance.now() * 0.008) * 0.08;
      targetBodyY = 0.88;
      targetTorsoX = -0.08;
      targetHeadX = -0.12;
      targetHeadY = 0.18 + wave;
      rShX = -2.35 + wave;
      rShZ = -0.32;
      rElX = -0.35;
      lShX = 0.28;
      lShZ = 0.38;
      lElX = -0.65;
      lHipX = -0.18;
      lHipZ = 0.14;
      lKneeX = 0.32;
      rHipX = 0.14;
      rHipZ = -0.12;
      rKneeX = 0.18;
    } else if (input.mode === 'sprinting') {
      this.runPhase += dt * (8 + input.speed * 0.48);
      const s = Math.sin(this.runPhase);
      const stride = Math.min(1.05, 0.4 + input.speed * 0.032);
      targetBodyY = 0.9 + Math.abs(Math.cos(this.runPhase)) * 0.06;
      targetBodyRotX = 0.28;
      targetTorsoX = 0.18;
      targetHeadX = -0.25;

      lShX = s * stride * 0.85;
      lElX = -0.95;
      rShX = -s * stride * 0.85;
      rElX = -0.95;

      lHipX = -s * stride;
      lKneeX = 0.35 + Math.max(0, s) * 0.9;
      rHipX = s * stride;
      rKneeX = 0.35 + Math.max(0, -s) * 0.9;
    } else if (input.mode === 'perching') {
      // Iconic crouched Spider-Man rooftop perch + subtle scanner look-around
      this.runPhase += dt * 1.4;
      const scanYaw = Math.sin(this.runPhase) * 0.22;
      targetBodyY = 0.54;
      targetTorsoX = 0.65;
      targetHeadX = -0.58;
      targetHeadY = scanYaw;
      lShX = -0.75;
      lShZ = 0.25;
      lElX = -0.25;
      rShX = 0.35;
      rShZ = -0.35;
      rElX = -0.8;
      lHipX = -1.45;
      lHipZ = 0.32;
      lKneeX = 1.95;
      rHipX = -1.25;
      rHipZ = -0.28;
      rKneeX = 1.85;
    } else {
      // Grounded idle breathing & subtle mask scan
      this.runPhase += dt * 2.1;
      const breath = Math.sin(this.runPhase) * 0.025;
      targetBodyY = 0.9 + breath * 0.35;
      targetTorsoX = 0.08 + breath;
      targetHeadX = -0.05;
      targetHeadY = Math.sin(this.runPhase * 0.55) * 0.14;
      lShX = 0.08;
      lShZ = 0.16;
      lElX = -0.35;
      rShX = 0.08;
      rShZ = -0.16;
      rElX = -0.35;
      lHipX = -0.12;
      lKneeX = 0.22;
      rHipX = 0.08;
      rKneeX = 0.14;
    }

    this.bodyPivot.position.y = THREE.MathUtils.lerp(this.bodyPivot.position.y, targetBodyY, k);

    if (input.mode === 'freefall' && input.flipTimer > 0 && trickStyle !== 1) {
      this.bodyPivot.rotation.x = targetBodyRotX;
    } else {
      let cur = this.bodyPivot.rotation.x % (Math.PI * 2);
      if (cur > Math.PI) cur -= Math.PI * 2;
      if (cur < -Math.PI) cur += Math.PI * 2;
      let diff = targetBodyRotX - cur;
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      this.bodyPivot.rotation.x = cur + diff * k;
    }

    if (input.mode === 'freefall' && input.flipTimer > 0 && trickStyle === 1) {
      this.bodyPivot.rotation.y = targetBodyRotY;
    } else {
      this.bodyPivot.rotation.y = THREE.MathUtils.lerp(this.bodyPivot.rotation.y, 0, k);
    }
    this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, targetBodyRotZ, k);

    this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, targetTorsoX, k);
    this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, targetHeadX, k);
    this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, targetHeadY, k);

    this.leftShoulder.rotation.x = THREE.MathUtils.lerp(this.leftShoulder.rotation.x, lShX, k);
    this.leftShoulder.rotation.z = THREE.MathUtils.lerp(this.leftShoulder.rotation.z, lShZ, k);
    this.leftElbow.rotation.x = THREE.MathUtils.lerp(this.leftElbow.rotation.x, lElX, k);

    this.rightShoulder.rotation.x = THREE.MathUtils.lerp(this.rightShoulder.rotation.x, rShX, k);
    this.rightShoulder.rotation.z = THREE.MathUtils.lerp(this.rightShoulder.rotation.z, rShZ, k);
    this.rightElbow.rotation.x = THREE.MathUtils.lerp(this.rightElbow.rotation.x, rElX, k);

    this.leftHip.rotation.x = THREE.MathUtils.lerp(this.leftHip.rotation.x, lHipX, k);
    this.leftHip.rotation.z = THREE.MathUtils.lerp(this.leftHip.rotation.z, lHipZ, k);
    this.leftKnee.rotation.x = THREE.MathUtils.lerp(this.leftKnee.rotation.x, lKneeX, k);

    this.rightHip.rotation.x = THREE.MathUtils.lerp(this.rightHip.rotation.x, rHipX, k);
    this.rightHip.rotation.z = THREE.MathUtils.lerp(this.rightHip.rotation.z, rHipZ, k);
    this.rightKnee.rotation.x = THREE.MathUtils.lerp(this.rightKnee.rotation.x, rKneeX, k);
  }

  public setSuitVariant(suit: SuitVariantId): void {
    this.currentSuit = suit;
    this.applyAppearance();
  }

  public setHero(hero: HeroId): void {
    this.currentHero = hero;
    this.applyAppearance();
  }

  public setVenomBurst(intensity: number): void {
    if (this.currentHero === 'miles') {
      this.venomBurst = Math.max(this.venomBurst, Math.min(1, intensity));
    }
  }

  private applyAppearance(): void {
    const isMiles = this.currentHero === 'miles';
    this.milesChevronGroup.visible = isMiles;
    this.bodyPivot.scale.set(isMiles ? 0.94 : 1.0, isMiles ? 0.96 : 1.0, isMiles ? 0.94 : 1.0);

    if (isMiles && this.currentSuit === 'classic') {
      // Iconic Miles Morales Brooklyn Stealth Crimson & Obsidian Suit
      this.matPrimary.color.setHex(0xe11d2a);
      this.matSecondary.color.setHex(0x14171f);
      this.matAccent.color.setHex(0xe11d2a);
      this.matEyes.color.setHex(0xfef2f2);
      this.matEyes.emissive.setHex(0xfca5a5);
      this.matEyes.emissiveIntensity = 0.34;
      this.matVenomGlow.color.setHex(0xfacc15);
      return;
    }

    const def = SUIT_VARIANTS[this.currentSuit] ?? SUIT_VARIANTS.classic;
    this.matPrimary.color.setHex(def.primaryHex);
    this.matSecondary.color.setHex(def.secondaryHex);
    this.matAccent.color.setHex(def.accentHex);
    this.matEyes.color.setHex(def.eyeHex);
    this.matEyes.emissive.setHex(def.eyeHex);
    const highGlowSuit =
      this.currentSuit === 'noir' ||
      this.currentSuit === 'spider2099' ||
      this.currentSuit === 'mk4' ||
      this.currentSuit === 'antiock' ||
      this.currentSuit === 'bigtime' ||
      this.currentSuit === 'miles_2020';
    this.matEyes.emissiveIntensity = highGlowSuit ? 0.72 : 0.28;
    this.matVenomGlow.color.setHex(
      this.currentSuit === 'noir' ||
        this.currentSuit === 'bigtime' ||
        this.currentSuit === 'miles_2020'
        ? 0x38bdf8
        : this.currentSuit === 'spider2099'
        ? 0xf43f5e
        : 0xfacc15
    );
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
      }
    });
    this.matPrimary.dispose();
    this.matSecondary.dispose();
    this.matAccent.dispose();
    this.matEyes.dispose();
    this.matShooter.dispose();
    this.matVenomGlow.dispose();
    (this.contactShadow.material as THREE.Material).dispose();
  }
}
