import * as THREE from 'three';

export interface CityTextures {
  glassFacade: THREE.CanvasTexture;
  glassNightEmissive: THREE.CanvasTexture;
  glassNormal: THREE.CanvasTexture;
  stoneFacade: THREE.CanvasTexture;
  stoneNormal: THREE.CanvasTexture;
  brickFacade: THREE.CanvasTexture;
  asphaltRoad: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  sidewalkTile: THREE.CanvasTexture;
  parkGrass: THREE.CanvasTexture;
  suitRed: THREE.CanvasTexture;
  suitBlue: THREE.CanvasTexture;
  suitNormal: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  maxAnisotropy: number,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function heightGridToNormalCanvas(
  size: number,
  sampleHeight: (x: number, y: number) => number,
  strength: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sampleHeight((x - 1 + size) % size, y);
      const hR = sampleHeight((x + 1) % size, y);
      const hU = sampleHeight(x, (y - 1 + size) % size);
      const hD = sampleHeight(x, (y + 1) % size);

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createCityTextures(maxAnisotropy: number): CityTextures {
  // 1. Glass curtain-wall skyscraper facade (fast 256x256)
  const glassCanvas = document.createElement('canvas');
  glassCanvas.width = 256;
  glassCanvas.height = 256;
  const gCtx = glassCanvas.getContext('2d')!;
  gCtx.fillStyle = '#192a3d';
  gCtx.fillRect(0, 0, 256, 256);

  const cols = 8;
  const rows = 8;
  const cw = 256 / cols;
  const rh = 256 / rows;

  for (let r = 0; r < rows; r++) {
    gCtx.fillStyle = '#0d1520';
    gCtx.fillRect(0, r * rh, 256, 4);
    for (let c = 0; c < cols; c++) {
      const seed = Math.sin(r * 73.1 + c * 19.7) * 43758.5453;
      const frac = seed - Math.floor(seed);
      const x = c * cw + 2;
      const y = r * rh + 5;
      const w = cw - 4;
      const h = rh - 7;
      gCtx.fillStyle = frac > 0.72 ? '#5a8ab8' : frac > 0.35 ? '#2f5377' : '#1e3852';
      gCtx.fillRect(x, y, w, h);
      gCtx.fillStyle = 'rgba(255,255,255,0.08)';
      gCtx.fillRect(x + 1, y + 1, w * 0.35, h - 2);
    }
  }

  // Emissive map for glass facade (lit offices at night)
  const glassEmissiveCanvas = document.createElement('canvas');
  glassEmissiveCanvas.width = 256;
  glassEmissiveCanvas.height = 256;
  const geCtx = glassEmissiveCanvas.getContext('2d')!;
  geCtx.fillStyle = '#000000';
  geCtx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = Math.sin(r * 113.3 + c * 41.9) * 19283.13;
      const frac = seed - Math.floor(seed);
      if (frac > 0.58) {
        geCtx.fillStyle = frac > 0.84 ? '#ffdca8' : '#9ad0ff';
        geCtx.fillRect(c * cw + 3, r * rh + 6, cw - 6, rh - 8);
      }
    }
  }

  // Glass mullion normal map (128x128)
  const glassNormalCanvas = heightGridToNormalCanvas(
    128,
    (x, y) => {
      const gx = x % 16;
      const gy = y % 16;
      return gx < 2 || gy < 3 ? 0.85 : 0.15;
    },
    1.8
  );

  // 2. Limestone / Art-Deco facade
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = 256;
  stoneCanvas.height = 256;
  const sCtx = stoneCanvas.getContext('2d')!;
  sCtx.fillStyle = '#998f80';
  sCtx.fillRect(0, 0, 256, 256);
  const sCols = 8;
  const sRows = 8;
  const scw = 256 / sCols;
  const srh = 256 / sRows;
  for (let r = 0; r < sRows; r++) {
    sCtx.fillStyle = '#7c7365';
    sCtx.fillRect(0, r * srh, 256, 3);
    for (let c = 0; c < sCols; c++) {
      const x = c * scw + 5;
      const y = r * srh + 5;
      const w = scw - 10;
      const h = srh - 8;
      sCtx.fillStyle = '#2e3744';
      sCtx.fillRect(x, y, w, h);
      sCtx.fillStyle = '#475569';
      sCtx.fillRect(x + 2, y + 2, w - 4, h * 0.45);
    }
  }

  const stoneNormalCanvas = heightGridToNormalCanvas(
    128,
    (x, y) => {
      const gx = x % 16;
      const gy = y % 16;
      const isWindow = gx >= 3 && gx <= 12 && gy >= 3 && gy <= 12;
      return isWindow ? 0.08 : 0.85 + Math.sin(x * 0.9 + y * 1.1) * 0.08;
    },
    1.7
  );

  // 3. Historic Brick Mid-Rise facade
  const brickCanvas = document.createElement('canvas');
  brickCanvas.width = 256;
  brickCanvas.height = 256;
  const bCtx = brickCanvas.getContext('2d')!;
  bCtx.fillStyle = '#783b2c';
  bCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    bCtx.fillStyle = 'rgba(0,0,0,0.12)';
    bCtx.fillRect(0, y, 256, 1.5);
  }
  const bCols = 6;
  const bRows = 8;
  const bcw = 256 / bCols;
  const brh = 256 / bRows;
  for (let r = 0; r < bRows; r++) {
    for (let c = 0; c < bCols; c++) {
      const x = c * bcw + 6;
      const y = r * brh + 6;
      const w = bcw - 12;
      const h = brh - 10;
      bCtx.fillStyle = '#a89c8a';
      bCtx.fillRect(x - 1, y - 3, w + 2, 3);
      bCtx.fillStyle = '#242b35';
      bCtx.fillRect(x, y, w, h);
    }
  }

  // 4. Asphalt street grid tile
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = 256;
  roadCanvas.height = 256;
  const rCtx = roadCanvas.getContext('2d')!;
  rCtx.fillStyle = '#252830';
  rCtx.fillRect(0, 0, 256, 256);
  rCtx.fillStyle = '#d49d2a';
  rCtx.fillRect(125, 0, 2, 256);
  rCtx.fillRect(129, 0, 2, 256);
  rCtx.fillStyle = 'rgba(235, 240, 248, 0.65)';
  for (let y = 8; y < 256; y += 32) {
    rCtx.fillRect(64, y, 2, 16);
    rCtx.fillRect(192, y, 2, 16);
  }

  const asphaltNormalCanvas = heightGridToNormalCanvas(
    64,
    (x, y) => {
      const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      return n - Math.floor(n);
    },
    0.75
  );

  // 5. Sidewalk paving tile
  const walkCanvas = document.createElement('canvas');
  walkCanvas.width = 128;
  walkCanvas.height = 128;
  const wCtx = walkCanvas.getContext('2d')!;
  wCtx.fillStyle = '#6f737a';
  wCtx.fillRect(0, 0, 128, 128);
  wCtx.strokeStyle = 'rgba(30,34,40,0.24)';
  wCtx.lineWidth = 2;
  for (let i = 0; i <= 128; i += 32) {
    wCtx.beginPath();
    wCtx.moveTo(i, 0);
    wCtx.lineTo(i, 128);
    wCtx.stroke();
    wCtx.beginPath();
    wCtx.moveTo(0, i);
    wCtx.lineTo(128, i);
    wCtx.stroke();
  }

  // 6. Park grass texture
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = 128;
  grassCanvas.height = 128;
  const grCtx = grassCanvas.getContext('2d')!;
  grCtx.fillStyle = '#335c36';
  grCtx.fillRect(0, 0, 128, 128);
  grCtx.fillStyle = '#3d6b40';
  for (let y = 0; y < 128; y += 16) {
    for (let x = 0; x < 128; x += 16) {
      if ((x + y) % 32 === 0) grCtx.fillRect(x, y, 8, 8);
    }
  }

  // 7. Spider-Man Crimson Suit Weave
  const suitRedCanvas = document.createElement('canvas');
  suitRedCanvas.width = 128;
  suitRedCanvas.height = 128;
  const srCtx = suitRedCanvas.getContext('2d')!;
  srCtx.fillStyle = '#cc1d25';
  srCtx.fillRect(0, 0, 128, 128);
  srCtx.strokeStyle = 'rgba(20, 10, 14, 0.52)';
  srCtx.lineWidth = 1.5;
  for (let x = 0; x <= 128; x += 16) {
    srCtx.beginPath();
    srCtx.moveTo(x, 0);
    srCtx.lineTo(x, 128);
    srCtx.stroke();
  }
  for (let y = 0; y <= 128; y += 16) {
    srCtx.beginPath();
    srCtx.moveTo(0, y);
    srCtx.lineTo(128, y);
    srCtx.stroke();
  }

  // 8. Spider-Man Deep Cobalt Suit
  const suitBlueCanvas = document.createElement('canvas');
  suitBlueCanvas.width = 128;
  suitBlueCanvas.height = 128;
  const sbCtx = suitBlueCanvas.getContext('2d')!;
  sbCtx.fillStyle = '#17386e';
  sbCtx.fillRect(0, 0, 128, 128);
  sbCtx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < 128; y += 8) {
    for (let x = y % 16 === 0 ? 0 : 4; x < 128; x += 8) {
      sbCtx.fillRect(x, y, 2, 2);
    }
  }

  // Suit Micro-Weave Normal Map
  const suitNormalCanvas = heightGridToNormalCanvas(
    64,
    (x, y) => {
      const gx = x % 8;
      const gy = y % 8;
      return gx === 0 || gy === 0 ? 0.9 : 0.25 + ((x + y) % 4) * 0.08;
    },
    1.15
  );

  // 9. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 64;
  shadowCanvas.height = 64;
  const shCtx = shadowCanvas.getContext('2d')!;
  const grad = shCtx.createRadialGradient(32, 32, 3, 32, 32, 30);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.3)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 64, 64);

  return {
    glassFacade: finalizeTexture(glassCanvas, maxAnisotropy, true, 1, 2),
    glassNightEmissive: finalizeTexture(glassEmissiveCanvas, maxAnisotropy, true, 1, 2),
    glassNormal: finalizeTexture(glassNormalCanvas, maxAnisotropy, false, 1, 2),
    stoneFacade: finalizeTexture(stoneCanvas, maxAnisotropy, true, 1, 2),
    stoneNormal: finalizeTexture(stoneNormalCanvas, maxAnisotropy, false, 1, 2),
    brickFacade: finalizeTexture(brickCanvas, maxAnisotropy, true, 1, 2),
    asphaltRoad: finalizeTexture(roadCanvas, maxAnisotropy, true, 22, 22),
    asphaltNormal: finalizeTexture(asphaltNormalCanvas, maxAnisotropy, false, 38, 38),
    sidewalkTile: finalizeTexture(walkCanvas, maxAnisotropy, true, 2, 2),
    parkGrass: finalizeTexture(grassCanvas, maxAnisotropy, true, 8, 8),
    suitRed: finalizeTexture(suitRedCanvas, maxAnisotropy, true, 2, 2),
    suitBlue: finalizeTexture(suitBlueCanvas, maxAnisotropy, true, 2, 2),
    suitNormal: finalizeTexture(suitNormalCanvas, maxAnisotropy, false, 3, 3),
    contactShadow: finalizeTexture(shadowCanvas, maxAnisotropy, true, 1, 1),
  };
}

export function disposeCityTextures(textures: CityTextures): void {
  Object.values(textures).forEach((tex) => tex.dispose());
}
