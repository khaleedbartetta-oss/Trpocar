import * as THREE from 'three';

export interface ProceduralTextures {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  desertMap: THREE.CanvasTexture;
  checkerMap: THREE.CanvasTexture;
  shadowMap: THREE.CanvasTexture;
  boostPadMap: THREE.CanvasTexture;
  particleMap: THREE.CanvasTexture;
  barrierMap: THREE.CanvasTexture;
  chevronSignMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // 1. Asphalt Albedo Map (512x512)
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 512;
  asphaltCanvas.height = 512;
  const actx = asphaltCanvas.getContext('2d')!;
  actx.fillStyle = '#252932';
  actx.fillRect(0, 0, 512, 512);

  // Fine mineral grain
  for (let i = 0; i < 16000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 28 + Math.floor(Math.random() * 28);
    actx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    actx.fillRect(x, y, 2, 2);
  }

  // Subtle tire rubber wear tracks along the two lanes
  const laneWearLeft = actx.createLinearGradient(110, 0, 210, 0);
  laneWearLeft.addColorStop(0, 'rgba(15,17,22,0)');
  laneWearLeft.addColorStop(0.5, 'rgba(12,14,18,0.28)');
  laneWearLeft.addColorStop(1, 'rgba(15,17,22,0)');
  actx.fillStyle = laneWearLeft;
  actx.fillRect(110, 0, 100, 512);

  const laneWearRight = actx.createLinearGradient(302, 0, 402, 0);
  laneWearRight.addColorStop(0, 'rgba(15,17,22,0)');
  laneWearRight.addColorStop(0.5, 'rgba(12,14,18,0.28)');
  laneWearRight.addColorStop(1, 'rgba(15,17,22,0)');
  actx.fillStyle = laneWearRight;
  actx.fillRect(302, 0, 100, 512);

  // Crisp edge lines
  actx.fillStyle = '#e5e7eb';
  actx.fillRect(18, 0, 10, 512);
  actx.fillRect(484, 0, 10, 512);

  // Center dashed line
  actx.fillStyle = '#f59e0b';
  actx.fillRect(251, 24, 10, 200);
  actx.fillRect(251, 280, 10, 200);

  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas);
  asphaltMap.colorSpace = THREE.SRGBColorSpace;
  asphaltMap.wrapS = THREE.RepeatWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  asphaltMap.anisotropy = maxAnisotropy;

  // 2. Asphalt Roughness Map (linear)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = 256;
  roughCanvas.height = 256;
  const rctx = roughCanvas.getContext('2d')!;
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 6000; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const g = 140 + Math.floor(Math.random() * 90);
    rctx.fillStyle = `rgb(${g},${g},${g})`;
    rctx.fillRect(x, y, 2, 2);
  }
  const asphaltRoughness = new THREE.CanvasTexture(roughCanvas);
  asphaltRoughness.wrapS = THREE.RepeatWrapping;
  asphaltRoughness.wrapT = THREE.RepeatWrapping;
  asphaltRoughness.anisotropy = maxAnisotropy;

  // 3. Red & White Racing Curb Texture
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  cctx.fillStyle = '#dc2626';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#f8fafc';
  cctx.fillRect(0, 128, 128, 128);
  // Subtle concrete wear
  cctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let i = 0; i < 800; i++) {
    cctx.fillRect(Math.random() * 128, Math.random() * 256, 2, 2);
  }
  const curbMap = new THREE.CanvasTexture(curbCanvas);
  curbMap.colorSpace = THREE.SRGBColorSpace;
  curbMap.wrapS = THREE.RepeatWrapping;
  curbMap.wrapT = THREE.RepeatWrapping;
  curbMap.anisotropy = maxAnisotropy;

  // 4. Desert / Canyon Ground Texture
  const desertCanvas = document.createElement('canvas');
  desertCanvas.width = 512;
  desertCanvas.height = 512;
  const dctx = desertCanvas.getContext('2d')!;
  dctx.fillStyle = '#c58b57';
  dctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const r = 175 + Math.floor(Math.random() * 40);
    const g = 120 + Math.floor(Math.random() * 35);
    const b = 72 + Math.floor(Math.random() * 25);
    dctx.fillStyle = `rgb(${r},${g},${b})`;
    dctx.fillRect(x, y, 3, 2);
  }
  // Wind-swept sand ripples
  dctx.strokeStyle = 'rgba(130, 82, 42, 0.14)';
  dctx.lineWidth = 3;
  for (let y = 0; y < 512; y += 22) {
    dctx.beginPath();
    dctx.moveTo(0, y);
    dctx.bezierCurveTo(170, y + 8, 340, y - 8, 512, y);
    dctx.stroke();
  }
  const desertMap = new THREE.CanvasTexture(desertCanvas);
  desertMap.colorSpace = THREE.SRGBColorSpace;
  desertMap.wrapS = THREE.RepeatWrapping;
  desertMap.wrapT = THREE.RepeatWrapping;
  desertMap.repeat.set(38, 38);
  desertMap.anisotropy = maxAnisotropy;

  // 5. Checkered Start/Finish Line & Banner
  const checkCanvas = document.createElement('canvas');
  checkCanvas.width = 512;
  checkCanvas.height = 128;
  const kctx = checkCanvas.getContext('2d')!;
  const sq = 32;
  for (let y = 0; y < 128; y += sq) {
    for (let x = 0; x < 512; x += sq) {
      const dark = ((x / sq) + (y / sq)) % 2 === 0;
      kctx.fillStyle = dark ? '#111827' : '#f8fafc';
      kctx.fillRect(x, y, sq, sq);
    }
  }
  const checkerMap = new THREE.CanvasTexture(checkCanvas);
  checkerMap.colorSpace = THREE.SRGBColorSpace;
  checkerMap.wrapS = THREE.RepeatWrapping;
  checkerMap.wrapT = THREE.RepeatWrapping;
  checkerMap.anisotropy = maxAnisotropy;

  // 6. Soft Radial Contact Shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;

  // 7. Nitro Boost Pad Texture (Glowing Chevron Arrows)
  const padCanvas = document.createElement('canvas');
  padCanvas.width = 256;
  padCanvas.height = 256;
  const pctx = padCanvas.getContext('2d')!;
  pctx.fillStyle = '#091526';
  pctx.fillRect(0, 0, 256, 256);
  pctx.strokeStyle = '#06b6d4';
  pctx.lineWidth = 10;
  pctx.strokeRect(8, 8, 240, 240);

  for (let row = 0; row < 3; row++) {
    const cy = 58 + row * 72;
    pctx.beginPath();
    pctx.moveTo(48, cy + 32);
    pctx.lineTo(128, cy - 16);
    pctx.lineTo(208, cy + 32);
    pctx.strokeStyle = row === 0 ? '#fef08a' : '#22d3ee';
    pctx.lineWidth = 18;
    pctx.lineCap = 'round';
    pctx.lineJoin = 'round';
    pctx.stroke();
  }
  const boostPadMap = new THREE.CanvasTexture(padCanvas);
  boostPadMap.colorSpace = THREE.SRGBColorSpace;
  boostPadMap.wrapS = THREE.RepeatWrapping;
  boostPadMap.wrapT = THREE.RepeatWrapping;
  boostPadMap.anisotropy = maxAnisotropy;

  // 8. Soft Radial Particle Sprite
  const partCanvas = document.createElement('canvas');
  partCanvas.width = 64;
  partCanvas.height = 64;
  const ptCtx = partCanvas.getContext('2d')!;
  const pGrad = ptCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  pGrad.addColorStop(0, 'rgba(255,255,255,1)');
  pGrad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
  pGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ptCtx.fillStyle = pGrad;
  ptCtx.fillRect(0, 0, 64, 64);
  const particleMap = new THREE.CanvasTexture(partCanvas);
  particleMap.colorSpace = THREE.SRGBColorSpace;

  // 9. Metallic Striped Guardrail Texture
  const barCanvas = document.createElement('canvas');
  barCanvas.width = 256;
  barCanvas.height = 128;
  const bctx = barCanvas.getContext('2d')!;
  bctx.fillStyle = '#94a3b8';
  bctx.fillRect(0, 0, 256, 128);
  bctx.fillStyle = '#64748b';
  bctx.fillRect(0, 0, 256, 22);
  bctx.fillRect(0, 102, 256, 26);
  // Reflective amber/white safety stripe along center rail
  bctx.fillStyle = '#f8fafc';
  bctx.fillRect(0, 48, 128, 28);
  bctx.fillStyle = '#ef4444';
  bctx.fillRect(128, 48, 128, 28);
  const barrierMap = new THREE.CanvasTexture(barCanvas);
  barrierMap.colorSpace = THREE.SRGBColorSpace;
  barrierMap.wrapS = THREE.RepeatWrapping;
  barrierMap.wrapT = THREE.ClampToEdgeWrapping;
  barrierMap.anisotropy = maxAnisotropy;

  // 10. Sharp Corner Chevron Warning Board Texture
  const chevCanvas = document.createElement('canvas');
  chevCanvas.width = 256;
  chevCanvas.height = 128;
  const chCtx = chevCanvas.getContext('2d')!;
  chCtx.fillStyle = '#0f172a';
  chCtx.fillRect(0, 0, 256, 128);
  chCtx.strokeStyle = '#f59e0b';
  chCtx.lineWidth = 8;
  chCtx.strokeRect(4, 4, 248, 120);
  for (let i = 0; i < 3; i++) {
    const cx = 56 + i * 68;
    chCtx.beginPath();
    chCtx.moveTo(cx - 22, 26);
    chCtx.lineTo(cx + 16, 64);
    chCtx.lineTo(cx - 22, 102);
    chCtx.strokeStyle = '#fbbf24';
    chCtx.lineWidth = 16;
    chCtx.lineCap = 'round';
    chCtx.lineJoin = 'round';
    chCtx.stroke();
  }
  const chevronSignMap = new THREE.CanvasTexture(chevCanvas);
  chevronSignMap.colorSpace = THREE.SRGBColorSpace;
  chevronSignMap.anisotropy = maxAnisotropy;

  return {
    asphaltMap,
    asphaltRoughness,
    curbMap,
    desertMap,
    checkerMap,
    shadowMap,
    boostPadMap,
    particleMap,
    barrierMap,
    chevronSignMap,
    dispose: () => {
      asphaltMap.dispose();
      asphaltRoughness.dispose();
      curbMap.dispose();
      desertMap.dispose();
      checkerMap.dispose();
      shadowMap.dispose();
      boostPadMap.dispose();
      particleMap.dispose();
      barrierMap.dispose();
      chevronSignMap.dispose();
    },
  };
}
