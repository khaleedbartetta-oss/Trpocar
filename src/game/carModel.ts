import * as THREE from 'three';

export interface CarModelRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  frontWheels: THREE.Group[]; // pivot group for steering
  wheelSpins: THREE.Group[]; // inner spinning wheel groups
  brakeMat: THREE.MeshStandardMaterial;
  nitroFlames: THREE.Mesh[];
  paintMaterial: THREE.MeshPhysicalMaterial;
  setPaintColor: (primaryHex: number, accentHex: number) => void;
  setHackerVisuals: (active: boolean) => void;
  setShadowsEnabled: (enabled: boolean) => void;
  setVisualState: (opts: {
    steerAngle: number;
    wheelSpinDelta: number;
    braking: boolean;
    boosting: boolean;
    pitch: number;
    roll: number;
  }) => void;
}

export function createRaceCarModel(
  primaryHex: number,
  accentHex: number,
  shadowMap: THREE.CanvasTexture,
  isSoftwareGl: boolean,
): CarModelRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Materials with varied roughness & metalness (>= 0.25 delta between adjacent parts)
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: primaryHex,
    metalness: 0.72,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });

  const accentMaterial = new THREE.MeshStandardMaterial({
    color: accentHex,
    metalness: 0.55,
    roughness: 0.28,
  });

  const carbonMaterial = new THREE.MeshStandardMaterial({
    color: 0x161922,
    metalness: 0.15,
    roughness: 0.78,
  });

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.1,
    roughness: 0.06,
    clearcoat: 1.0,
    transmission: isSoftwareGl ? 0 : 0.45,
    transparent: true,
    opacity: isSoftwareGl ? 0.72 : 0.92,
    ior: 1.5,
  });

  const chromeMaterial = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.95,
    roughness: 0.14,
  });

  const rubberMaterial = new THREE.MeshStandardMaterial({
    color: 0x141518,
    metalness: 0.05,
    roughness: 0.88,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    emissive: 0xfef08a,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });

  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xef4444,
    emissiveIntensity: 0.85,
    roughness: 0.25,
  });

  // 1. Sculpted Aerodynamic Chassis (ExtrudeGeometry side profile extruded along X)
  // Local coords: +Z front, -Z rear, +Y up
  const chassisShape = new THREE.Shape();
  chassisShape.moveTo(-2.15, 0.24);
  chassisShape.lineTo(2.15, 0.22);
  chassisShape.lineTo(2.22, 0.40);
  chassisShape.quadraticCurveTo(1.85, 0.64, 0.95, 0.72);
  chassisShape.lineTo(0.25, 1.08);
  chassisShape.lineTo(-0.95, 1.08);
  chassisShape.lineTo(-1.75, 0.78);
  chassisShape.lineTo(-2.18, 0.72);
  chassisShape.lineTo(-2.15, 0.24);

  const chassisGeo = new THREE.ExtrudeGeometry(chassisShape, {
    steps: 1,
    depth: 1.72,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 3,
  });
  // Rotate so X-extrusion becomes car width, profile (X->Z, Y->Y)
  chassisGeo.rotateY(-Math.PI / 2);
  // Center along X (extrusion went from 0 to -1.72 after rotateY(-PI/2))
  chassisGeo.translate(0.86, 0, 0);
  chassisGeo.computeVertexNormals();

  const chassisMesh = new THREE.Mesh(chassisGeo, paintMaterial);
  chassisMesh.castShadow = !isSoftwareGl;
  chassisMesh.receiveShadow = true;
  bodyGroup.add(chassisMesh);

  // 2. Sculpted Cockpit Canopy / Windshield
  const canopyShape = new THREE.Shape();
  canopyShape.moveTo(-1.12, 0.74);
  canopyShape.lineTo(0.86, 0.72);
  canopyShape.lineTo(0.22, 1.12);
  canopyShape.lineTo(-0.88, 1.12);
  canopyShape.closePath();

  const canopyGeo = new THREE.ExtrudeGeometry(canopyShape, {
    steps: 1,
    depth: 1.30,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  canopyGeo.rotateY(-Math.PI / 2);
  canopyGeo.translate(0.65, 0, 0);
  const canopyMesh = new THREE.Mesh(canopyGeo, glassMaterial);
  bodyGroup.add(canopyMesh);

  // 3. Carbon Lower Splitter, Side Skirts & Rear Diffuser
  const undertray = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.11, 4.42), carbonMaterial);
  undertray.position.set(0, 0.22, 0.02);
  undertray.castShadow = !isSoftwareGl;
  bodyGroup.add(undertray);

  const frontSplitter = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.07, 0.44), carbonMaterial);
  frontSplitter.position.set(0, 0.19, 2.18);
  bodyGroup.add(frontSplitter);

  // Accent racing stripe along hood & roof
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.04, 1.38), accentMaterial);
  hoodStripe.position.set(0, 0.66, 1.36);
  hoodStripe.rotation.x = 0.14;
  bodyGroup.add(hoodStripe);

  // 4. Rear GT Wing Spoiler + Twin Pylons
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.06, 0.07, 0.38), carbonMaterial);
  wingBlade.position.set(0, 1.24, -1.96);
  wingBlade.rotation.x = -0.09;
  wingBlade.castShadow = !isSoftwareGl;
  bodyGroup.add(wingBlade);

  const wingTipL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.42), accentMaterial);
  wingTipL.position.set(1.03, 1.22, -1.96);
  const wingTipR = wingTipL.clone();
  wingTipR.position.x = -1.03;
  bodyGroup.add(wingTipL, wingTipR);

  const pylonGeo = new THREE.BoxGeometry(0.07, 0.46, 0.18);
  const pylonL = new THREE.Mesh(pylonGeo, carbonMaterial);
  pylonL.position.set(0.46, 0.98, -1.95);
  const pylonR = pylonL.clone();
  pylonR.position.x = -0.46;
  bodyGroup.add(pylonL, pylonR);

  // 5. Side Mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.24, 0.10, 0.14);
  const mirrorL = new THREE.Mesh(mirrorGeo, paintMaterial);
  mirrorL.position.set(1.02, 0.84, 0.42);
  const mirrorR = mirrorL.clone();
  mirrorR.position.x = -1.02;
  bodyGroup.add(mirrorL, mirrorR);

  // 6. Headlights & Rear Taillight Bar
  const headGeo = new THREE.BoxGeometry(0.38, 0.11, 0.12);
  const headL = new THREE.Mesh(headGeo, headlightMat);
  headL.position.set(0.68, 0.46, 2.21);
  headL.rotation.y = 0.16;
  const headR = new THREE.Mesh(headGeo, headlightMat);
  headR.position.set(-0.68, 0.46, 2.21);
  headR.rotation.y = -0.16;
  bodyGroup.add(headL, headR);

  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.11, 0.08), brakeMat);
  tailBar.position.set(0, 0.62, -2.23);
  bodyGroup.add(tailBar);

  // 7. Dual Exhaust Pipes & Nitro Flame Cones
  const exhaustGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.24, 14);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustL = new THREE.Mesh(exhaustGeo, chromeMaterial);
  exhaustL.position.set(0.42, 0.30, -2.26);
  const exhaustR = exhaustL.clone();
  exhaustR.position.x = -0.42;
  bodyGroup.add(exhaustL, exhaustR);

  const flameGeo = new THREE.ConeGeometry(0.14, 0.95, 12);
  flameGeo.rotateX(-Math.PI / 2); // tip points -Z
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flameL = new THREE.Mesh(flameGeo, flameMat);
  flameL.position.set(0.42, 0.30, -2.75);
  flameL.visible = false;
  const flameR = flameL.clone();
  flameR.position.x = -0.42;
  bodyGroup.add(flameL, flameR);
  const nitroFlames = [flameL, flameR];

  // 8. 4 Articulated Wheels (Rubber Tire + Alloy Rim + 5 Spokes + Brake Caliper)
  const wheelRadius = 0.37;
  const wheelWidth = 0.31;
  const wheelPositions: Array<{ x: number; z: number; isFront: boolean }> = [
    { x: 0.96, z: 1.38, isFront: true },
    { x: -0.96, z: 1.38, isFront: true },
    { x: 0.98, z: -1.36, isFront: false },
    { x: -0.98, z: -1.36, isFront: false },
  ];

  const tireGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 24);
  tireGeo.rotateZ(Math.PI / 2);

  const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, wheelWidth + 0.02, 16);
  rimGeo.rotateZ(Math.PI / 2);

  const hubGeo = new THREE.CylinderGeometry(0.08, 0.08, wheelWidth + 0.05, 12);
  hubGeo.rotateZ(Math.PI / 2);

  const spokeGeo = new THREE.BoxGeometry(wheelWidth + 0.03, 0.42, 0.055);

  const frontWheels: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];

  const shadowCasters: THREE.Mesh[] = [chassisMesh, undertray, wingBlade];

  for (const wp of wheelPositions) {
    const steerGroup = new THREE.Group();
    steerGroup.position.set(wp.x, wheelRadius, wp.z);

    const spinGroup = new THREE.Group();
    steerGroup.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, rubberMaterial);
    tire.castShadow = !isSoftwareGl;
    shadowCasters.push(tire);
    spinGroup.add(tire);

    const rim = new THREE.Mesh(rimGeo, chromeMaterial);
    spinGroup.add(rim);

    const hub = new THREE.Mesh(hubGeo, accentMaterial);
    spinGroup.add(hub);

    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, carbonMaterial);
      spoke.rotation.x = (s * Math.PI) / 3;
      spinGroup.add(spoke);
    }

    root.add(steerGroup);
    wheelSpins.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(steerGroup);
    }
  }

  // 9. Soft Contact Shadow Grounding Plane (prevents floating appearance)
  const contactShadowGeo = new THREE.PlaneGeometry(3.0, 5.2);
  contactShadowGeo.rotateX(-Math.PI / 2);
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: shadowMap,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.position.set(0, 0.02, 0);
  root.add(contactShadow);

  return {
    root,
    bodyGroup,
    frontWheels,
    wheelSpins,
    brakeMat,
    nitroFlames,
    paintMaterial,
    setPaintColor: (newPrimary: number, newAccent: number) => {
      paintMaterial.color.setHex(newPrimary);
      accentMaterial.color.setHex(newAccent);
    },
    setHackerVisuals: (active: boolean) => {
      if (active) {
        paintMaterial.emissive.setHex(0x059669);
        paintMaterial.emissiveIntensity = 0.55;
        flameMat.color.setHex(0x10b981);
      } else {
        paintMaterial.emissive.setHex(0x000000);
        paintMaterial.emissiveIntensity = 0;
        flameMat.color.setHex(0x38bdf8);
      }
    },
    setShadowsEnabled: (enabled: boolean) => {
      for (const m of shadowCasters) {
        m.castShadow = enabled;
      }
    },
    setVisualState: ({ steerAngle, wheelSpinDelta, braking, boosting, pitch, roll }) => {
      for (const fw of frontWheels) {
        fw.rotation.y = steerAngle;
      }
      for (const ws of wheelSpins) {
        ws.rotation.x += wheelSpinDelta;
      }
      bodyGroup.rotation.x = pitch;
      bodyGroup.rotation.z = roll;
      brakeMat.emissiveIntensity = braking ? 3.0 : 0.85;
      for (const f of nitroFlames) {
        f.visible = boosting;
        if (boosting) {
          const jitter = 0.85 + Math.random() * 0.45;
          f.scale.set(1, 1, jitter);
        }
      }
    },
  };
}
