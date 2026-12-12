import * as THREE from 'three';
import { ProceduralTextures } from './textures';

export interface TrackSample {
  index: number;
  s: number; // 0..1
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

export interface BoostPadZone {
  s: number;
  lateralOffset: number;
  pos: THREE.Vector3;
  radius: number;
}

export interface TrackData {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  roadHalfWidth: number;
  wallHalfWidth: number;
  boostPads: BoostPadZone[];
  startLights: THREE.MeshStandardMaterial[];
  minimapPath: string;
  worldToMinimap: (x: number, z: number) => { x: number; y: number };
  getClosestSample: (x: number, z: number, hintIndex?: number) => {
    sample: TrackSample;
    lateral: number; // + right, - left
    distSq: number;
  };
  groundHeightAt: (x: number, z: number) => number;
  setShadowQuality: (quality: 'low' | 'medium' | 'high') => void;
}

export const ROAD_HALF_WIDTH = 9.5;
export const CURB_WIDTH = 1.1;
export const WALL_HALF_WIDTH = 13.0;
const SAMPLE_COUNT = 720;

export function buildRaceTrack(textures: ProceduralTextures, isSoftwareGl: boolean): TrackData {
  const group = new THREE.Group();

  // Exciting closed-loop Grand Prix circuit (~1,080m lap) with sweeping fast corners, hairpin, S-chicane & elevation bridge
  const controlPoints = [
    new THREE.Vector3(0, 0.0, 0),
    new THREE.Vector3(0, 0.0, 88),
    new THREE.Vector3(28, 1.4, 165),
    new THREE.Vector3(105, 3.2, 200),
    new THREE.Vector3(188, 2.2, 168),
    new THREE.Vector3(212, 0.5, 92),
    new THREE.Vector3(165, 0.0, 32),
    new THREE.Vector3(115, 0.0, -18),
    new THREE.Vector3(168, 1.8, -88),
    new THREE.Vector3(156, 3.8, -172),
    new THREE.Vector3(78, 4.2, -214),
    new THREE.Vector3(-12, 2.0, -182),
    new THREE.Vector3(-68, 0.4, -124),
    new THREE.Vector3(-28, 0.0, -68),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
  const totalLength = curve.getLength();

  // Pre-compute dense track samples
  const samples: TrackSample[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const s = i / SAMPLE_COUNT;
    const pos = curve.getPointAt(s);
    const tangent = curve.getTangentAt(s).normalize();
    // Horizontal right vector (tangent x up) -> (-tz, 0, tx) normalized
    const right = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
    samples.push({ index: i, s, pos, tangent, right, curvature: 0 });
  }

  // Compute curvature for AI braking & corner signs
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const prev = samples[(i - 3 + SAMPLE_COUNT) % SAMPLE_COUNT];
    const next = samples[(i + 3) % SAMPLE_COUNT];
    const dAngle = prev.tangent.angleTo(next.tangent);
    samples[i].curvature = dAngle;
  }

  // Helper: nearest sample lookup
  function getClosestSample(x: number, z: number, hintIndex?: number) {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < SAMPLE_COUNT) {
      for (let offset = -40; offset <= 40; offset++) {
        const idx = (hintIndex + offset + SAMPLE_COUNT) % SAMPLE_COUNT;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
      // Fallback full scan if drifted far
      if (bestDistSq > 900) {
        for (let i = 0; i < SAMPLE_COUNT; i++) {
          const p = samples[i].pos;
          const dx = x - p.x;
          const dz = z - p.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < SAMPLE_COUNT; i += 2) {
        const p = samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
      // Refine around coarse match
      const base = bestIdx;
      for (let offset = -4; offset <= 4; offset++) {
        const idx = (base + offset + SAMPLE_COUNT) % SAMPLE_COUNT;
        const p = samples[idx].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = idx;
        }
      }
    }

    const sample = samples[bestIdx];
    const dx = x - sample.pos.x;
    const dz = z - sample.pos.z;
    const lateral = dx * sample.right.x + dz * sample.right.z;
    return { sample, lateral, distSq: bestDistSq };
  }

  // Terrain height field outside road corridor (never boxes the world in!)
  function groundHeightAt(x: number, z: number): number {
    // Broad canyon rolling dunes outside track
    const macro =
      Math.sin(x * 0.014) * Math.cos(z * 0.013) * 5.2 +
      Math.sin(x * 0.032 + 1.2) * Math.sin(z * 0.028) * 1.9;
    // Outer canyon ridge rises softly past 260m from center
    const radialDist = Math.hypot(x - 65, z + 10);
    const rim = Math.max(0, radialDist - 245) * 0.11;
    return macro + rim;
  }

  // 1. Build Road Ribbon Mesh + Curbs + Guardrail Barriers
  const buildRibbon = (
    innerOffset: number,
    outerOffset: number,
    yOffset: number,
    vScale: number,
  ): THREE.BufferGeometry => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const segs = SAMPLE_COUNT;

    for (let i = 0; i <= segs; i++) {
      const sObj = samples[i % SAMPLE_COUNT];
      const pL = sObj.pos.clone().addScaledVector(sObj.right, innerOffset);
      const pR = sObj.pos.clone().addScaledVector(sObj.right, outerOffset);
      verts.push(pL.x, pL.y + yOffset, pL.z);
      verts.push(pR.x, pR.y + yOffset, pR.z);
      const vCoord = (i / segs) * vScale;
      uvs.push(0, vCoord, 1, vCoord);
    }

    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  // Asphalt Road
  textures.asphaltMap.repeat.set(1, Math.round(totalLength / 16));
  textures.asphaltRoughness.repeat.set(1, Math.round(totalLength / 16));
  const roadGeo = buildRibbon(-ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.02, 1);
  const roadMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.88,
    metalness: 0.06,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Road Shoulder / Apron under road so edges look thick & grounded
  const shoulderGeo = buildRibbon(-WALL_HALF_WIDTH, WALL_HALF_WIDTH, -0.02, 1);
  const shoulderMat = new THREE.MeshStandardMaterial({
    color: 0x7c5d41,
    roughness: 0.95,
    metalness: 0.02,
  });
  const shoulderMesh = new THREE.Mesh(shoulderGeo, shoulderMat);
  shoulderMesh.receiveShadow = true;
  group.add(shoulderMesh);

  // Left & Right Curbs
  textures.curbMap.repeat.set(1, Math.round(totalLength / 4.5));
  const curbMat = new THREE.MeshStandardMaterial({
    map: textures.curbMap,
    roughness: 0.65,
    metalness: 0.05,
  });
  const leftCurb = new THREE.Mesh(
    buildRibbon(-ROAD_HALF_WIDTH - CURB_WIDTH, -ROAD_HALF_WIDTH, 0.04, 1),
    curbMat,
  );
  const rightCurb = new THREE.Mesh(
    buildRibbon(ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + CURB_WIDTH, 0.04, 1),
    curbMat,
  );
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // Metallic Safety Guardrails along both outer walls (vertical extruded wall ribbon)
  const buildBarrierWall = (latOffset: number, flipNormal: boolean) => {
    const verts: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const wallHeight = 1.05;
    const step = 2; // every 2 samples for crisp curves

    for (let i = 0; i <= SAMPLE_COUNT; i += step) {
      const sObj = samples[i % SAMPLE_COUNT];
      const base = sObj.pos.clone().addScaledVector(sObj.right, latOffset);
      verts.push(base.x, base.y - 0.1, base.z);
      verts.push(base.x, base.y + wallHeight, base.z);
      const u = (i / SAMPLE_COUNT) * 60;
      uvs.push(u, 0, u, 1);
    }
    const ringCount = Math.floor(SAMPLE_COUNT / step);
    for (let i = 0; i < ringCount; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (flipNormal) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  };

  const barrierMat = new THREE.MeshStandardMaterial({
    map: textures.barrierMap,
    color: 0xf1f5f9,
    metalness: 0.52,
    roughness: 0.36,
    side: THREE.DoubleSide,
  });
  const barrierL = new THREE.Mesh(buildBarrierWall(-WALL_HALF_WIDTH, false), barrierMat);
  const barrierR = new THREE.Mesh(buildBarrierWall(WALL_HALF_WIDTH, true), barrierMat);
  barrierL.castShadow = !isSoftwareGl;
  barrierR.castShadow = !isSoftwareGl;
  barrierL.receiveShadow = true;
  barrierR.receiveShadow = true;
  group.add(barrierL, barrierR);

  // 2. Vast Desert Canyon Terrain Mesh (blended cleanly below track corridor)
  const terrainSize = 900;
  const terrainSegs = 120;
  const terrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, terrainSegs, terrainSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  terrainGeo.translate(65, 0, -10);

  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const nearest = getClosestSample(vx, vz);
    const distToRoad = Math.sqrt(nearest.distSq);
    const rawH = groundHeightAt(vx, vz);
    // Smoothly blend terrain to sit just beneath the road apron near the track
    const roadTargetY = nearest.sample.pos.y - 0.14;
    const blend = THREE.MathUtils.smoothstep(distToRoad, WALL_HALF_WIDTH + 2, WALL_HALF_WIDTH + 32);
    const finalY = THREE.MathUtils.lerp(roadTargetY, rawH, blend);
    posAttr.setY(i, finalY);
  }
  terrainGeo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.desertMap,
    roughness: 0.94,
    metalness: 0.02,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 3. Start / Finish Checkered Strip + Overhead Gantry Arch + Starting Lights
  const startSample = samples[0];
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);

  const finishLineGeo = new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2, 3.8);
  finishLineGeo.rotateX(-Math.PI / 2);
  const finishLineMat = new THREE.MeshStandardMaterial({
    map: textures.checkerMap,
    roughness: 0.6,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const finishLine = new THREE.Mesh(finishLineGeo, finishLineMat);
  finishLine.position.copy(startSample.pos).add(new THREE.Vector3(0, 0.04, 0));
  finishLine.rotation.y = startYaw;
  group.add(finishLine);

  // Gantry Arch Group
  const gantry = new THREE.Group();
  gantry.position.copy(startSample.pos);
  gantry.rotation.y = startYaw;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.78,
    roughness: 0.3,
  });
  const postGeo = new THREE.CylinderGeometry(0.42, 0.52, 9.2, 12);
  const postL = new THREE.Mesh(postGeo, steelMat);
  postL.position.set(-ROAD_HALF_WIDTH - 1.8, 4.6, 0);
  postL.castShadow = !isSoftwareGl;
  const postR = postL.clone();
  postR.position.x = ROAD_HALF_WIDTH + 1.8;

  const crossbar = new THREE.Mesh(
    new THREE.BoxGeometry((ROAD_HALF_WIDTH + 2.2) * 2, 1.55, 1.1),
    steelMat,
  );
  crossbar.position.set(0, 8.6, 0);
  crossbar.castShadow = !isSoftwareGl;

  const bannerFront = new THREE.Mesh(
    new THREE.PlaneGeometry((ROAD_HALF_WIDTH + 1.2) * 2, 1.35),
    new THREE.MeshStandardMaterial({ map: textures.checkerMap, roughness: 0.5 }),
  );
  bannerFront.position.set(0, 8.6, 0.56);
  const bannerBack = bannerFront.clone();
  bannerBack.rotation.y = Math.PI;
  bannerBack.position.z = -0.56;

  // 3 Start Light Pods on Gantry (facing back toward grid along -Z)
  const startLights: THREE.MeshStandardMaterial[] = [];
  const podGeo = new THREE.SphereGeometry(0.32, 16, 12);
  for (let i = 0; i < 3; i++) {
    const lMat = new THREE.MeshStandardMaterial({
      color: 0x330505,
      emissive: 0xef4444,
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });
    const pod = new THREE.Mesh(podGeo, lMat);
    pod.position.set((i - 1) * 1.4, 7.6, -0.52);
    gantry.add(pod);
    startLights.push(lMat);
  }
  gantry.add(postL, postR, crossbar, bannerFront, bannerBack);
  group.add(gantry);

  // 3b. Trackside Grandstand Stadium Bleachers beside Start/Finish straightaway
  const standGroup = new THREE.Group();
  const standAnchor = samples[Math.floor(SAMPLE_COUNT * 0.02)];
  const standYaw = Math.atan2(standAnchor.tangent.x, standAnchor.tangent.z);
  const standPos = standAnchor.pos.clone().addScaledVector(standAnchor.right, -(WALL_HALF_WIDTH + 9.5));
  standGroup.position.set(standPos.x, standPos.y - 0.1, standPos.z);
  standGroup.rotation.y = standYaw;

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85, metalness: 0.1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.4 });
  const tierColors = [0xef4444, 0x38bdf8, 0xfbbf24, 0xf8fafc];
  for (let tier = 0; tier < 4; tier++) {
    const stepMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 0.9 + tier * 0.85, 36),
      tier % 2 === 0 ? concreteMat : new THREE.MeshStandardMaterial({ color: tierColors[tier], roughness: 0.7 }),
    );
    stepMesh.position.set(-tier * 2.1, (0.9 + tier * 0.85) * 0.5, 0);
    stepMesh.receiveShadow = true;
    standGroup.add(stepMesh);
  }
  const standRoof = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.35, 37.5), roofMat);
  standRoof.position.set(-3.2, 6.2, 0);
  standRoof.rotation.z = 0.16;
  const standTrim = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, 37.6), trimMat);
  standTrim.position.set(1.9, 5.4, 0);
  standGroup.add(standRoof, standTrim);
  group.add(standGroup);

  // 4. Glowing Boost Pads along strategic straightaways & exits
  const boostPadSpecs = [
    { s: 0.08, lateral: -3.2 },
    { s: 0.29, lateral: 3.4 },
    { s: 0.51, lateral: 0.0 },
    { s: 0.72, lateral: -3.0 },
    { s: 0.89, lateral: 3.2 },
  ];
  const boostPads: BoostPadZone[] = [];
  const padGeo = new THREE.PlaneGeometry(3.8, 7.2);
  padGeo.rotateX(-Math.PI / 2);
  const padMat = new THREE.MeshStandardMaterial({
    map: textures.boostPadMap,
    emissive: 0x06b6d4,
    emissiveMap: textures.boostPadMap,
    emissiveIntensity: 1.45,
    roughness: 0.3,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  for (const spec of boostPadSpecs) {
    const idx = Math.floor(spec.s * SAMPLE_COUNT) % SAMPLE_COUNT;
    const smp = samples[idx];
    const padPos = smp.pos.clone().addScaledVector(smp.right, spec.lateral);
    const padMesh = new THREE.Mesh(padGeo, padMat);
    padMesh.position.set(padPos.x, padPos.y + 0.045, padPos.z);
    padMesh.rotation.y = Math.atan2(smp.tangent.x, smp.tangent.z);
    group.add(padMesh);
    boostPads.push({
      s: spec.s,
      lateralOffset: spec.lateral,
      pos: padPos,
      radius: 3.6,
    });
  }

  // 5. Instanced Trackside Light Poles, Desert Mesas, and Palm/Cypress Trees
  const dummy = new THREE.Object3D();

  // 5a. Trackside Light Poles (every 24 samples along alternating or both edges)
  const poleIndices: number[] = [];
  for (let i = 12; i < SAMPLE_COUNT; i += 24) {
    poleIndices.push(i);
  }
  const poleGeo = new THREE.CylinderGeometry(0.14, 0.22, 6.8, 8);
  poleGeo.translate(0, 3.4, 0);
  const poleInst = new THREE.InstancedMesh(poleGeo, steelMat, poleIndices.length);
  const lampGeo = new THREE.BoxGeometry(1.1, 0.22, 0.36);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 1.5,
  });
  const lampInst = new THREE.InstancedMesh(lampGeo, lampMat, poleIndices.length);

  poleIndices.forEach((sIdx, i) => {
    const smp = samples[sIdx];
    const side = i % 2 === 0 ? 1 : -1;
    const p = smp.pos.clone().addScaledVector(smp.right, side * (WALL_HALF_WIDTH + 0.9));
    const yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
    dummy.position.set(p.x, p.y - 0.1, p.z);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);

    // Lamp arm extends inward over the track edge
    const lp = p.clone().addScaledVector(smp.right, -side * 0.65);
    dummy.position.set(lp.x, p.y + 6.7, lp.z);
    dummy.updateMatrix();
    lampInst.setMatrixAt(i, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  lampInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  lampInst.computeBoundingSphere();
  group.add(poleInst, lampInst);

  // 5b. Instanced Desert Sandstone Rock Mesas & Boulders (with scale & color variation)
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Flatten slightly & anchor bottom at y = 0
  rockGeo.scale(1.3, 0.9, 1.15);
  rockGeo.translate(0, 0.75, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.03,
  });
  const rockCount = 95;
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = !isSoftwareGl;
  rockInst.receiveShadow = true;

  let placedRocks = 0;
  let attempt = 0;
  const rockColor = new THREE.Color();
  while (placedRocks < rockCount && attempt < 800) {
    attempt++;
    const angle = Math.random() * Math.PI * 2;
    const radius = 35 + Math.random() * 290;
    const rx = 65 + Math.cos(angle) * radius;
    const rz = -10 + Math.sin(angle) * radius;
    const nearest = getClosestSample(rx, rz);
    if (Math.sqrt(nearest.distSq) < WALL_HALF_WIDTH + 14) continue;

    const ry = groundHeightAt(rx, rz) - 0.35;
    const sc = 2.6 + Math.random() * 7.5;
    const heightScale = sc * (0.75 + Math.random() * 1.1);
    dummy.position.set(rx, ry, rz);
    dummy.rotation.set((Math.random() - 0.5) * 0.2, Math.random() * Math.PI * 2, 0);
    dummy.scale.set(sc, heightScale, sc * (0.8 + Math.random() * 0.4));
    dummy.updateMatrix();
    rockInst.setMatrixAt(placedRocks, dummy.matrix);

    // Subtle sandstone tint variation
    rockColor.setHSL(0.068 + (Math.random() - 0.5) * 0.02, 0.42, 0.38 + Math.random() * 0.14);
    rockInst.setColorAt(placedRocks, rockColor);
    placedRocks++;
  }
  rockInst.count = placedRocks;
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  // 5c. Instanced Desert Palms / Oasis Pines around trackside pockets
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.32, 5.2, 7);
  trunkGeo.translate(0, 2.6, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.92 });
  const crownGeo = new THREE.ConeGeometry(2.1, 3.6, 7);
  crownGeo.translate(0, 5.8, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 });

  const treeCount = 85;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, treeCount);
  trunkInst.castShadow = !isSoftwareGl;
  crownInst.castShadow = !isSoftwareGl;

  let placedTrees = 0;
  attempt = 0;
  const leafColor = new THREE.Color();
  while (placedTrees < treeCount && attempt < 900) {
    attempt++;
    const sIdx = Math.floor(Math.random() * SAMPLE_COUNT);
    const smp = samples[sIdx];
    const side = Math.random() > 0.5 ? 1 : -1;
    const lat = side * (WALL_HALF_WIDTH + 6 + Math.random() * 28);
    const tx = smp.pos.x + smp.right.x * lat;
    const tz = smp.pos.z + smp.right.z * lat;
    const check = getClosestSample(tx, tz);
    if (Math.sqrt(check.distSq) < WALL_HALF_WIDTH + 4.5) continue;

    const ty = groundHeightAt(tx, tz) - 0.2;
    const sc = 0.85 + Math.random() * 0.32; // ±15% variation
    dummy.position.set(tx, ty, tz);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.08);
    dummy.scale.set(sc, sc * (0.9 + Math.random() * 0.3), sc);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(placedTrees, dummy.matrix);
    crownInst.setMatrixAt(placedTrees, dummy.matrix);

    leafColor.setHSL(0.28 + (Math.random() - 0.5) * 0.05, 0.45, 0.28 + Math.random() * 0.12);
    crownInst.setColorAt(placedTrees, leafColor);
    placedTrees++;
  }
  trunkInst.count = placedTrees;
  crownInst.count = placedTrees;
  trunkInst.instanceMatrix.needsUpdate = true;
  crownInst.instanceMatrix.needsUpdate = true;
  if (crownInst.instanceColor) crownInst.instanceColor.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  crownInst.computeBoundingSphere();
  group.add(trunkInst, crownInst);

  // 5d. Corner Chevron Warning Signs on sharp curves
  const signTargets: Array<{ pos: THREE.Vector3; yaw: number }> = [];
  for (let i = 10; i < SAMPLE_COUNT - 10; i += 14) {
    const smp = samples[i];
    if (smp.curvature < 0.13) continue;
    const prevT = samples[(i - 4 + SAMPLE_COUNT) % SAMPLE_COUNT].tangent;
    const nextT = samples[(i + 4) % SAMPLE_COUNT].tangent;
    const crossY = prevT.z * nextT.x - prevT.x * nextT.z;
    // Place on the outside of the turn
    const outerSide = crossY > 0 ? -1 : 1;
    const sp = smp.pos.clone().addScaledVector(smp.right, outerSide * (WALL_HALF_WIDTH + 0.35));
    const faceYaw = Math.atan2(-smp.tangent.x, -smp.tangent.z);
    signTargets.push({ pos: sp, yaw: faceYaw });
  }
  if (signTargets.length > 0) {
    const boardGeo = new THREE.BoxGeometry(3.4, 1.7, 0.18);
    const boardMat = new THREE.MeshStandardMaterial({
      map: textures.chevronSignMap,
      emissive: 0xf59e0b,
      emissiveMap: textures.chevronSignMap,
      emissiveIntensity: 0.45,
      roughness: 0.4,
    });
    const signInst = new THREE.InstancedMesh(boardGeo, boardMat, signTargets.length);
    const signPostGeo = new THREE.CylinderGeometry(0.1, 0.12, 2.2, 6);
    const signPostInst = new THREE.InstancedMesh(signPostGeo, steelMat, signTargets.length);
    signTargets.forEach((st, idx) => {
      dummy.position.set(st.pos.x, st.pos.y + 1.9, st.pos.z);
      dummy.rotation.set(0, st.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      signInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(st.pos.x, st.pos.y + 0.9, st.pos.z);
      dummy.updateMatrix();
      signPostInst.setMatrixAt(idx, dummy.matrix);
    });
    signInst.instanceMatrix.needsUpdate = true;
    signPostInst.instanceMatrix.needsUpdate = true;
    signInst.computeBoundingSphere();
    signPostInst.computeBoundingSphere();
    group.add(signInst, signPostInst);
  }

  // 6. Compute SVG Minimap projection & path
  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (const s of samples) {
    if (s.pos.x < minX) minX = s.pos.x;
    if (s.pos.x > maxX) maxX = s.pos.x;
    if (s.pos.z < minZ) minZ = s.pos.z;
    if (s.pos.z > maxZ) maxZ = s.pos.z;
  }
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const maxSpan = Math.max(spanX, spanZ);
  const pad = 10;
  const mapSize = 100 - pad * 2;
  const offsetX = pad + (mapSize - (spanX / maxSpan) * mapSize) / 2;
  const offsetY = pad + (mapSize - (spanZ / maxSpan) * mapSize) / 2;

  const worldToMinimap = (wx: number, wz: number) => ({
    x: offsetX + ((wx - minX) / maxSpan) * mapSize,
    y: offsetY + ((wz - minZ) / maxSpan) * mapSize,
  });

  const pathParts: string[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 6) {
    const pt = worldToMinimap(samples[i].pos.x, samples[i].pos.z);
    pathParts.push(`${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
  }
  pathParts.push('Z');
  const minimapPath = pathParts.join(' ');

  const setShadowQuality = (quality: 'low' | 'medium' | 'high') => {
    const highShadows = quality === 'high';
    const medOrHigh = quality !== 'low';
    barrierL.castShadow = highShadows;
    barrierR.castShadow = highShadows;
    postL.castShadow = medOrHigh;
    postR.castShadow = medOrHigh;
    crossbar.castShadow = medOrHigh;
    rockInst.castShadow = highShadows;
    trunkInst.castShadow = highShadows;
    crownInst.castShadow = highShadows;
  };

  return {
    group,
    curve,
    samples,
    totalLength,
    roadHalfWidth: ROAD_HALF_WIDTH,
    wallHalfWidth: WALL_HALF_WIDTH,
    boostPads,
    startLights,
    minimapPath,
    worldToMinimap,
    getClosestSample,
    groundHeightAt,
    setShadowQuality,
  };
}
