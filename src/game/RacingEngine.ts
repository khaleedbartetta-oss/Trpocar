import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RaceAudioEngine } from './audio';
import { CarModelRig, createRaceCarModel } from './carModel';
import { createProceduralTextures, ProceduralTextures } from './textures';
import { buildRaceTrack, ROAD_HALF_WIDTH, TrackData, WALL_HALF_WIDTH } from './track';
import {
  CameraMode,
  CAR_SPECS,
  CarSpec,
  DEFAULT_HACKER_STATE,
  GamePhase,
  GraphicsQuality,
  HackerModeState,
  HudTelemetry,
  LanPlayerInfo,
  MinimapDot,
  RaceResult,
  RemoteRacerState,
  TouchInputState,
} from './types';

interface RacerEntity {
  id: string;
  isPlayer: boolean;
  colorCss: string;
  rig: CarModelRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number; // m/s
  lateralVel: number;
  steerAngle: number;
  steerValue: number;
  driftSlip: number;
  pitch: number;
  roll: number;
  sampleIndex: number;
  prevS: number;
  lapIndex: number; // starts at -1 just behind finish line
  totalProgress: number;
  nitro: number; // 0..100
  padBoostTimer: number;
  aiTargetLane: number;
  aiSpeedSkill: number;
  hitFlashTimer: number;
}

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  g: number;
  b: number;
}

export interface EngineCallbacks {
  onPhaseChange: (phase: GamePhase) => void;
  onTelemetry: (data: HudTelemetry) => void;
  onFinish: (result: RaceResult) => void;
}

interface RemoteRacerEntity {
  id: string;
  slot: number;
  colorCss: string;
  rig: CarModelRig;
  x: number;
  y: number;
  z: number;
  yaw: number;
  driftSlip: number;
  speed: number;
  steerAngle: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetDriftSlip: number;
  targetSpeed: number;
  targetSteerAngle: number;
  braking: boolean;
  boosting: boolean;
  totalProgress: number;
}

export interface LanRaceHooks {
  onSendState: (state: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    driftSlip: number;
    speed: number;
    steerAngle: number;
    braking: boolean;
    boosting: boolean;
    totalProgress: number;
    lap: number;
  }) => void;
  onSendFinish: (totalTimeMs: number, bestLapMs: number | null) => void;
}

const TOTAL_LAPS = 3;
const BEST_LAP_STORAGE_KEY = 'turbo_asphalt_best_lap_ms';
const PARTICLE_POOL_SIZE = 220;
const WORLD_SPEED_SCALE = 0.72;

function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + diff * (1 - Math.exp(-lambda * dt));
}

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export class RacingEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private keyLight: THREE.DirectionalLight;
  private textures: ProceduralTextures;
  private track: TrackData;
  public audio: RaceAudioEngine;

  private racers: RacerEntity[] = [];
  private selectedSpec: CarSpec = CAR_SPECS[0];
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'chase';
  private graphicsQuality: GraphicsQuality = 'high';
  private particleDensity = 1.0;

  private keys = new Set<string>();
  private touchInput: TouchInputState = {
    left: false,
    right: false,
    throttle: false,
    brake: false,
    boost: false,
    drift: false,
  };

  private frameId = 0;
  private lastTime = 0;
  private elapsedTitleTime = 0;
  private countdownTimer = 0;
  private lastCountdownInt = 4;

  private raceElapsedMs = 0;
  private currentLapStartMs = 0;
  private lastLapMs: number | null = null;
  private bestLapMs: number | null = null;
  private lastCompletedLap = 1;

  private hitstopTimer = 0;
  private shakeIntensity = 0;
  private hudEmitAccum = 0;

  // VIP Hacker Mode State
  private hackerMode: HackerModeState = { ...DEFAULT_HACKER_STATE };
  private cheatSeqStep = 0;
  private cheatSeqLastTime = 0;

  // LAN Multiplayer State
  private isLanMode = false;
  private lanPlayerId: string | null = null;
  private remoteRacers = new Map<string, RemoteRacerEntity>();
  private lanSendAccum = 0;
  private lanHooks: LanRaceHooks | null = null;

  // Camera smoothing state
  private camPos = new THREE.Vector3(0, 5, -15);
  private camTarget = new THREE.Vector3(0, 1, 0);
  private camYaw = 0;
  private camRoll = 0;
  private camFov = 62;

  // Pooled GPU Particles
  private particlePool: ParticleSlot[] = [];
  private particlePositions: Float32Array;
  private particleColors: Float32Array;
  private particleGeo: THREE.BufferGeometry;
  private particlePoints: THREE.Points;
  private particleCursor = 0;

  // Pooled Tire Skid Marks
  private skidInst: THREE.InstancedMesh;
  private skidCursor = 0;
  private skidDummy = new THREE.Object3D();
  private skidCooldown = 0;

  private disposed = false;

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.audio = new RaceAudioEngine();

    const storedBest = localStorage.getItem(BEST_LAP_STORAGE_KEY);
    if (storedBest) {
      const parsed = Number(storedBest);
      if (Number.isFinite(parsed) && parsed > 1000) {
        this.bestLapMs = parsed;
      }
    }

    // 1. Renderer Setup (Software WebGL guarded)
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Sky Gradient Backdrop & Horizon Fog
    this.scene = new THREE.Scene();
    const skyColor = new THREE.Color(0xebd2b0);
    this.scene.background = skyColor;
    this.scene.fog = new THREE.FogExp2(0xebd2b0, 0.002);

    // Procedural Sunset Sky Dome + Warm Sun Disc
    const skyGeo = new THREE.SphereGeometry(620, 24, 16);
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 4;
    skyCanvas.height = 256;
    const sctx = skyCanvas.getContext('2d')!;
    const skyGrad = sctx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0.0, '#1e3a5f');
    skyGrad.addColorStop(0.38, '#5b7fa6');
    skyGrad.addColorStop(0.54, '#eab38f');
    skyGrad.addColorStop(0.62, '#ebd2b0');
    skyGrad.addColorStop(1.0, '#ebd2b0');
    sctx.fillStyle = skyGrad;
    sctx.fillRect(0, 0, 4, 256);
    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      skyGeo,
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.scene.add(skyDome);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(34, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff3d1, fog: false }),
    );
    sunDisc.position.set(280, 175, 360);
    sunDisc.lookAt(0, 0, 0);
    this.scene.add(sunDisc);

    // 3. Mandatory Studio Environment Reflection (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 1.15;
    pmremGenerator.dispose();

    // 4. Camera
    const aspect = (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.25, 950);

    // 5. Three-Point Warm/Cool Outdoor Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x9a6b42, 0.9);
    this.scene.add(hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfff1d6, 2.15);
    this.keyLight.position.set(60, 85, 45);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 10;
    this.keyLight.shadow.camera.far = 220;
    const d = 48;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    const rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.6);
    rimLight.position.set(-50, 30, -60);
    this.scene.add(rimLight);

    // 6. Textures & Closed-Loop Track
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.track = buildRaceTrack(this.textures, this.isSoftwareGl);
    this.scene.add(this.track.group);

    // 7. Pooled Particle System
    this.particlePositions = new Float32Array(PARTICLE_POOL_SIZE * 3);
    this.particleColors = new Float32Array(PARTICLE_POOL_SIZE * 3);
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      this.particlePool.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -500,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        r: 1,
        g: 1,
        b: 1,
      });
      this.particlePositions[i * 3 + 1] = -500;
    }
    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePositions, 3));
    this.particleGeo.setAttribute('color', new THREE.BufferAttribute(this.particleColors, 3));
    const partMat = new THREE.PointsMaterial({
      size: 1.15,
      map: this.textures.particleMap,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.particlePoints = new THREE.Points(this.particleGeo, partMat);
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    // 7b. Pooled Tire Skid Marks on Asphalt
    const skidGeo = new THREE.PlaneGeometry(0.42, 1.35);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0f17,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.skidInst = new THREE.InstancedMesh(skidGeo, skidMat, 180);
    this.skidInst.frustumCulled = false;
    this.clearSkidMarks();
    this.scene.add(this.skidInst);

    // 8. Create Player & 3 AI Rival Cars
    this.createRacers();
    this.resetGridPositions();

    // Pre-warm shaders on GPU devices
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.lastTime = performance.now();
    this.emitHud();
    this.scheduleNextFrame();
  }

  private createRacers(): void {
    const rivalConfigs = [
      { id: 'ai-1', primary: 0x10b981, accent: 0xfef08a, css: '#10b981', lane: -3.8, skill: 0.96 },
      { id: 'ai-2', primary: 0x7c3aed, accent: 0x38bdf8, css: '#7c3aed', lane: 3.6, skill: 0.92 },
      { id: 'ai-3', primary: 0x0f172a, accent: 0xf43f5e, css: '#f43f5e', lane: -1.0, skill: 0.88 },
    ];

    const playerRig = createRaceCarModel(
      this.selectedSpec.primaryHex,
      this.selectedSpec.accentHex,
      this.textures.shadowMap,
      this.isSoftwareGl,
    );
    this.scene.add(playerRig.root);
    this.racers.push({
      id: 'player',
      isPlayer: true,
      colorCss: this.selectedSpec.cssColor,
      rig: playerRig,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      speed: 0,
      lateralVel: 0,
      steerAngle: 0,
      steerValue: 0,
      driftSlip: 0,
      pitch: 0,
      roll: 0,
      sampleIndex: 0,
      prevS: 0.97,
      lapIndex: -1,
      totalProgress: -0.03,
      nitro: 100,
      padBoostTimer: 0,
      aiTargetLane: 0,
      aiSpeedSkill: 1,
      hitFlashTimer: 0,
    });

    for (const rc of rivalConfigs) {
      const rig = createRaceCarModel(rc.primary, rc.accent, this.textures.shadowMap, this.isSoftwareGl);
      this.scene.add(rig.root);
      this.racers.push({
        id: rc.id,
        isPlayer: false,
        colorCss: rc.css,
        rig,
        x: 0,
        y: 0,
        z: 0,
        yaw: 0,
        speed: 0,
        lateralVel: 0,
        steerAngle: 0,
        steerValue: 0,
        driftSlip: 0,
        pitch: 0,
        roll: 0,
        sampleIndex: 0,
        prevS: 0.97,
        lapIndex: -1,
        totalProgress: -0.03,
        nitro: 100,
        padBoostTimer: 0,
        aiTargetLane: rc.lane,
        aiSpeedSkill: rc.skill,
        hitFlashTimer: 0,
      });
    }
  }

  private resetGridPositions(): void {
    const N = this.track.samples.length;
    // Grid slots staggered just behind finish line (s = 0.962 .. 0.984)
    const gridSlots = [
      { s: 0.966, lat: -3.2 }, // Player starts P4
      { s: 0.972, lat: 3.2 },
      { s: 0.978, lat: -3.2 },
      { s: 0.984, lat: 3.2 },
    ];

    this.racers.forEach((r, idx) => {
      const slot = gridSlots[idx];
      const smpIdx = Math.floor(slot.s * N) % N;
      const smp = this.track.samples[smpIdx];
      r.x = smp.pos.x + smp.right.x * slot.lat;
      r.z = smp.pos.z + smp.right.z * slot.lat;
      r.y = smp.pos.y;
      r.yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
      r.speed = 0;
      r.lateralVel = 0;
      r.steerAngle = 0;
      r.steerValue = 0;
      r.driftSlip = 0;
      r.pitch = 0;
      r.roll = 0;
      r.sampleIndex = smpIdx;
      r.prevS = smp.s;
      r.lapIndex = -1;
      r.totalProgress = -1 + smp.s;
      r.nitro = 100;
      r.padBoostTimer = 0;
      r.hitFlashTimer = 0;

      r.rig.root.position.set(r.x, r.y, r.z);
      r.rig.root.rotation.set(0, r.yaw, 0);
      r.rig.setVisualState({
        steerAngle: 0,
        wheelSpinDelta: 0,
        braking: false,
        boosting: false,
        pitch: 0,
        roll: 0,
      });
    });

    // Snap camera behind player
    const p = this.racers[0];
    this.camYaw = p.yaw;
    this.camPos.set(
      p.x - Math.sin(p.yaw) * 7.4,
      p.y + 2.95,
      p.z - Math.cos(p.yaw) * 7.4,
    );
    this.camTarget.set(p.x + Math.sin(p.yaw) * 10, p.y + 1.25, p.z + Math.cos(p.yaw) * 10);
    this.setStartLightsState(0);
    this.lastLapMs = null;
    this.clearSkidMarks();
  }

  private clearSkidMarks(): void {
    this.skidCursor = 0;
    this.skidDummy.position.set(0, -500, 0);
    this.skidDummy.scale.set(0.001, 0.001, 0.001);
    this.skidDummy.updateMatrix();
    for (let i = 0; i < 180; i++) {
      this.skidInst.setMatrixAt(i, this.skidDummy.matrix);
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
  }

  private spawnSkidPair(x: number, y: number, z: number, yaw: number): void {
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const rearX = -Math.sin(yaw) * 1.36;
    const rearZ = -Math.cos(yaw) * 1.36;
    for (const side of [-0.96, 0.96]) {
      this.skidDummy.position.set(x + rearX + rightX * side, y + 0.055, z + rearZ + rightZ * side);
      this.skidDummy.rotation.set(0, yaw, 0);
      this.skidDummy.scale.set(1, 1, 1);
      this.skidDummy.updateMatrix();
      this.skidInst.setMatrixAt(this.skidCursor, this.skidDummy.matrix);
      this.skidCursor = (this.skidCursor + 1) % 180;
    }
    this.skidInst.instanceMatrix.needsUpdate = true;
  }

  private resetPlayerToTrack(): void {
    const p = this.racers[0];
    if (!p) return;
    const closest = this.track.getClosestSample(p.x, p.z, p.sampleIndex);
    p.x = closest.sample.pos.x;
    p.y = closest.sample.pos.y;
    p.z = closest.sample.pos.z;
    p.yaw = Math.atan2(closest.sample.tangent.x, closest.sample.tangent.z);
    p.speed = Math.max(8, p.speed * 0.5);
    p.driftSlip = 0;
    p.steerValue = 0;
  }

  private setStartLightsState(litCount: number, isGreen = false): void {
    this.track.startLights.forEach((mat, i) => {
      if (isGreen) {
        mat.color.setHex(0x064e3b);
        mat.emissive.setHex(0x10b981);
        mat.emissiveIntensity = 3.2;
      } else if (i < litCount) {
        mat.color.setHex(0x7f1d1d);
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 2.8;
      } else {
        mat.color.setHex(0x271010);
        mat.emissive.setHex(0xef4444);
        mat.emissiveIntensity = 0.15;
      }
    });
  }

  public setCarSpec(spec: CarSpec): void {
    this.selectedSpec = spec;
    const player = this.racers[0];
    if (player) {
      player.colorCss = spec.cssColor;
      player.rig.setPaintColor(spec.primaryHex, spec.accentHex);
    }
  }

  private disposeObjectResources(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.Points || child instanceof THREE.InstancedMesh) {
        child.geometry?.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material?.dispose();
        }
      }
    });
  }

  private clearRemoteRacers(): void {
    for (const remote of this.remoteRacers.values()) {
      this.scene.remove(remote.rig.root);
      this.disposeObjectResources(remote.rig.root);
    }
    this.remoteRacers.clear();
  }

  private placeOnGridSlot(r: { x: number; y: number; z: number; yaw: number }, slotIdx: number): {
    smpIdx: number;
    s: number;
  } {
    const N = this.track.samples.length;
    const gridSlots = [
      { s: 0.966, lat: -3.2 },
      { s: 0.972, lat: 3.2 },
      { s: 0.978, lat: -3.2 },
      { s: 0.984, lat: 3.2 },
    ];
    const slot = gridSlots[slotIdx % gridSlots.length];
    const smpIdx = Math.floor(slot.s * N) % N;
    const smp = this.track.samples[smpIdx];
    r.x = smp.pos.x + smp.right.x * slot.lat;
    r.z = smp.pos.z + smp.right.z * slot.lat;
    r.y = smp.pos.y;
    r.yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
    return { smpIdx, s: smp.s };
  }

  public startRace(): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.isLanMode = false;
    this.lanPlayerId = null;
    this.lanHooks = null;
    this.clearRemoteRacers();
    this.resetHackerMode();
    this.racers.forEach((r) => {
      r.rig.root.visible = true;
    });

    this.audio.unlock();
    this.resetGridPositions();
    this.raceElapsedMs = 0;
    this.currentLapStartMs = 0;
    this.lastCompletedLap = 1;
    this.countdownTimer = 3.2;
    this.lastCountdownInt = 4;
    this.hitstopTimer = 0;
    this.shakeIntensity = 0;
    this.phase = 'countdown';
    this.callbacks.onPhaseChange('countdown');
    this.emitHud();
  }

  public startLanRace(
    localPlayerId: string,
    players: LanPlayerInfo[],
    hooks: LanRaceHooks,
  ): void {
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.isLanMode = true;
    this.lanPlayerId = localPlayerId;
    this.lanHooks = hooks;
    this.lanSendAccum = 0;
    this.clearRemoteRacers();
    this.resetHackerMode();

    // Hide AI cars in LAN mode
    for (let i = 1; i < this.racers.length; i++) {
      this.racers[i].rig.root.visible = false;
    }
    this.racers[0].rig.root.visible = true;

    this.audio.unlock();
    this.resetGridPositions();

    const localInfo = players.find((pl) => pl.id === localPlayerId);
    const localSlot = localInfo ? localInfo.slot : 0;
    const p = this.racers[0];
    const placed = this.placeOnGridSlot(p, localSlot);
    p.sampleIndex = placed.smpIdx;
    p.prevS = placed.s;
    p.totalProgress = -1 + placed.s;
    p.rig.root.position.set(p.x, p.y, p.z);
    p.rig.root.rotation.set(0, p.yaw, 0);

    // Snap camera behind local player's assigned slot
    this.camYaw = p.yaw;
    this.camPos.set(
      p.x - Math.sin(p.yaw) * 7.4,
      p.y + 2.95,
      p.z - Math.cos(p.yaw) * 7.4,
    );
    this.camTarget.set(p.x + Math.sin(p.yaw) * 10, p.y + 1.25, p.z + Math.cos(p.yaw) * 10);

    // Spawn remote human player cars
    for (const pl of players) {
      if (pl.id === localPlayerId) continue;
      const spec = CAR_SPECS.find((c) => c.id === pl.carId) || CAR_SPECS[1];
      const rig = createRaceCarModel(
        spec.primaryHex,
        spec.accentHex,
        this.textures.shadowMap,
        this.isSoftwareGl,
      );
      rig.setShadowsEnabled(!this.isSoftwareGl && this.graphicsQuality !== 'low');
      this.scene.add(rig.root);
      const pose = { x: 0, y: 0, z: 0, yaw: 0 };
      const rPlaced = this.placeOnGridSlot(pose, pl.slot);
      rig.root.position.set(pose.x, pose.y, pose.z);
      rig.root.rotation.set(0, pose.yaw, 0);

      this.remoteRacers.set(pl.id, {
        id: pl.id,
        slot: pl.slot,
        colorCss: spec.cssColor,
        rig,
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        driftSlip: 0,
        speed: 0,
        steerAngle: 0,
        targetX: pose.x,
        targetY: pose.y,
        targetZ: pose.z,
        targetYaw: pose.yaw,
        targetDriftSlip: 0,
        targetSpeed: 0,
        targetSteerAngle: 0,
        braking: false,
        boosting: false,
        totalProgress: -1 + rPlaced.s,
      });
    }

    this.raceElapsedMs = 0;
    this.currentLapStartMs = 0;
    this.lastCompletedLap = 1;
    this.countdownTimer = 3.2;
    this.lastCountdownInt = 4;
    this.hitstopTimer = 0;
    this.shakeIntensity = 0;
    this.phase = 'countdown';
    this.callbacks.onPhaseChange('countdown');
    this.emitHud();
  }

  public applyRemoteStates(states: RemoteRacerState[]): void {
    if (!this.isLanMode) return;
    for (const st of states) {
      if (st.id === this.lanPlayerId) continue;
      const remote = this.remoteRacers.get(st.id);
      if (!remote) continue;
      remote.targetX = st.x;
      remote.targetY = st.y;
      remote.targetZ = st.z;
      remote.targetYaw = st.yaw;
      remote.targetDriftSlip = st.driftSlip;
      remote.targetSpeed = st.speed;
      remote.targetSteerAngle = st.steerAngle;
      remote.braking = st.braking;
      remote.boosting = st.boosting;
      remote.totalProgress = st.totalProgress;
    }
  }

  public syncLanPlayers(players: LanPlayerInfo[]): void {
    if (!this.isLanMode) return;
    const activeIds = new Set(players.map((p) => p.id));
    for (const [id, remote] of this.remoteRacers.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(remote.rig.root);
        this.disposeObjectResources(remote.rig.root);
        this.remoteRacers.delete(id);
      }
    }
  }

  public togglePause(): void {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.audio.updateDriving({ active: false, speedRatio: 0, rpmRatio: 0, drifting: false, boosting: false });
      this.callbacks.onPhaseChange('paused');
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.lastTime = performance.now();
      this.callbacks.onPhaseChange('playing');
    }
  }

  public returnToLobbyKeepLan(): void {
    this.returnToTitle();
  }

  public returnToTitle(): void {
    this.phase = 'title';
    this.isLanMode = false;
    this.lanPlayerId = null;
    this.lanHooks = null;
    this.clearRemoteRacers();
    this.resetHackerMode();
    this.racers.forEach((r) => {
      r.rig.root.visible = true;
    });
    this.audio.updateDriving({ active: false, speedRatio: 0, rpmRatio: 0, drifting: false, boosting: false });
    this.resetGridPositions();
    this.callbacks.onPhaseChange('title');
    this.emitHud();
  }

  private resetHackerMode(): void {
    this.hackerMode = { ...DEFAULT_HACKER_STATE };
    this.cheatSeqStep = 0;
    this.racers[0]?.rig.setHackerVisuals(false);
  }

  public toggleHackerMode(force?: boolean): boolean {
    const next = typeof force === 'boolean' ? force : !this.hackerMode.enabled;
    this.hackerMode.enabled = next;
    if (next) {
      this.hackerMode.infiniteNitro = true;
      this.hackerMode.hyperSpeed = true;
      this.hackerMode.godGrip = true;
      if (this.racers[0]) {
        this.racers[0].nitro = 100;
      }
    } else {
      this.hackerMode.autoPilot = false;
      this.hackerMode.freezeRivals = false;
    }
    this.racers[0]?.rig.setHackerVisuals(next);
    this.audio.unlock();
    this.audio.playHackerToggle(next);
    this.emitHud();
    return next;
  }

  public setHackerOption(
    key: keyof Omit<HackerModeState, 'enabled'>,
    value?: boolean,
  ): void {
    if (!this.hackerMode.enabled) return;
    const nextVal = typeof value === 'boolean' ? value : !this.hackerMode[key];
    this.hackerMode[key] = nextVal;
    if (key === 'infiniteNitro' && nextVal && this.racers[0]) {
      this.racers[0].nitro = 100;
    }
    this.emitHud();
  }

  public hackerSkipLap(): void {
    if (!this.hackerMode.enabled || this.isLanMode || this.phase !== 'playing') return;
    const p = this.racers[0];
    if (!p) return;
    p.lapIndex += 1;
    p.totalProgress = p.lapIndex + p.prevS;
    this.audio.playBoostPad();
    this.emitHud();
  }

  public submitCheatCode(rawCode: string): boolean {
    if (this.phase !== 'playing' && this.phase !== 'countdown' && this.phase !== 'paused') {
      return false;
    }
    const cleaned = rawCode.trim().toLowerCase();
    if (cleaned === 'vip' || cleaned === 'رين' || cleaned === 'رهح') {
      this.toggleHackerMode(true);
      return true;
    }
    return false;
  }

  public setGraphicsQuality(quality: GraphicsQuality): void {
    this.graphicsQuality = quality;
    const dpr = window.devicePixelRatio || 1;

    if (quality === 'high') {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1.15 : Math.min(dpr, 2));
      this.renderer.toneMappingExposure = 1.12;
      this.scene.environmentIntensity = 1.18;
      this.keyLight.intensity = 2.15;
      this.particleDensity = 1.0;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0019;
      }
      this.camera.far = 960;
      this.camera.updateProjectionMatrix();
    } else if (quality === 'medium') {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(dpr, 1.35));
      this.renderer.toneMappingExposure = 1.06;
      this.scene.environmentIntensity = 0.88;
      this.keyLight.intensity = 2.0;
      this.particleDensity = 0.6;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0026;
      }
      this.camera.far = 780;
      this.camera.updateProjectionMatrix();
    } else {
      this.renderer.setPixelRatio(this.isSoftwareGl ? 0.85 : 1);
      this.renderer.toneMappingExposure = 1.0;
      this.scene.environmentIntensity = 0.55;
      this.keyLight.intensity = 1.85;
      this.particleDensity = 0.25;
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0034;
      }
      this.camera.far = 620;
      this.camera.updateProjectionMatrix();
    }

    const shadowsOn = !this.isSoftwareGl && quality !== 'low';
    this.renderer.shadowMap.enabled = shadowsOn;
    this.keyLight.castShadow = shadowsOn;

    const targetMapSize = quality === 'high' ? 2048 : 1024;
    if (shadowsOn && this.keyLight.shadow.mapSize.x !== targetMapSize) {
      this.keyLight.shadow.mapSize.set(targetMapSize, targetMapSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;

    this.track.setShadowQuality(this.isSoftwareGl ? 'low' : quality);
    for (const r of this.racers) {
      r.rig.setShadowsEnabled(shadowsOn);
    }
    for (const r of this.remoteRacers.values()) {
      r.rig.setShadowsEnabled(shadowsOn);
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'far', 'hood'];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.emitHud();
    return next;
  }

  public setTouchInput(patch: Partial<TouchInputState>): void {
    Object.assign(this.touchInput, patch);
  }

  public getMinimapPath(): string {
    return this.track.minimapPath;
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    maxLife: number,
  ): void {
    const slot = this.particlePool[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_POOL_SIZE;
    slot.active = true;
    slot.life = 0;
    slot.maxLife = maxLife;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.r = r;
    slot.g = g;
    slot.b = b;
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.particlePositions[i * 3 + 1] = -500;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy += 0.4 * dt;
      const fade = 1 - p.life / p.maxLife;
      this.particlePositions[i * 3] = p.x;
      this.particlePositions[i * 3 + 1] = p.y;
      this.particlePositions[i * 3 + 2] = p.z;
      this.particleColors[i * 3] = p.r * fade;
      this.particleColors[i * 3 + 1] = p.g * fade;
      this.particleColors[i * 3 + 2] = p.b * fade;
    }
    this.particleGeo.attributes.position.needsUpdate = true;
    this.particleGeo.attributes.color.needsUpdate = true;
  }

  private updateTrackProgress(racer: RacerEntity): void {
    const res = this.track.getClosestSample(racer.x, racer.z, racer.sampleIndex);
    racer.sampleIndex = res.sample.index;
    const curS = res.sample.s;

    if (racer.prevS > 0.82 && curS < 0.18) {
      racer.lapIndex += 1;
    } else if (racer.prevS < 0.18 && curS > 0.82) {
      racer.lapIndex -= 1;
    }
    racer.prevS = curS;
    racer.totalProgress = racer.lapIndex + curS;
  }

  private isPlayerSlipstreaming(): boolean {
    const p = this.racers[0];
    if (p.speed < 18) return false;
    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);
    const targets: Array<{ x: number; z: number; yaw: number }> = [];
    if (this.isLanMode) {
      for (const r of this.remoteRacers.values()) targets.push(r);
    } else {
      for (let i = 1; i < this.racers.length; i++) targets.push(this.racers[i]);
    }
    for (const other of targets) {
      const dx = other.x - p.x;
      const dz = other.z - p.z;
      const forwardDist = dx * fwdX + dz * fwdZ;
      if (forwardDist > 4 && forwardDist < 26) {
        const sideDist = Math.abs(dx * fwdZ - dz * fwdX);
        if (sideDist < 2.8) return true;
      }
    }
    return false;
  }

  private stepPlayerPhysics(dt: number): {
    drifting: boolean;
    boosting: boolean;
    braking: boolean;
    wrongWay: boolean;
    slipstreaming: boolean;
  } {
    const p = this.racers[0];
    const spec = this.selectedSpec;
    const isHacker = this.hackerMode.enabled;
    const hackerHyper = isHacker && this.hackerMode.hyperSpeed;
    const hackerNitro = isHacker && this.hackerMode.infiniteNitro;
    const hackerGrip = isHacker && this.hackerMode.godGrip;
    const hackerAuto = isHacker && this.hackerMode.autoPilot;

    const baseMaxSpeedMs = (spec.topSpeedKmh / 3.6) * WORLD_SPEED_SCALE;
    const maxSpeedMs = baseMaxSpeedMs * (hackerHyper ? 1.68 : 1.0);

    const manualThrottle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchInput.throttle;
    const manualBrake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchInput.brake;
    const manualLeft =
      this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left;
    const manualRight =
      this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right;
    const manualBoost = this.keys.has('Space') || this.touchInput.boost;
    const wantDrift =
      this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchInput.drift;

    let throttle = manualThrottle;
    const brake = manualBrake;
    let steerInput = (manualLeft ? 1 : 0) - (manualRight ? 1 : 0);
    let wantBoost = manualBoost;

    if (hackerAuto && !manualBrake) {
      const N = this.track.samples.length;
      const lookIdx = (p.sampleIndex + 10) % N;
      const farIdx = (p.sampleIndex + 22) % N;
      const lookSmp = this.track.samples[lookIdx];
      const farSmp = this.track.samples[farIdx];
      const targetX = lookSmp.pos.x;
      const targetZ = lookSmp.pos.z;
      const desiredYaw = Math.atan2(targetX - p.x, targetZ - p.z);
      const yawDiff = Math.atan2(Math.sin(desiredYaw - p.yaw), Math.cos(desiredYaw - p.yaw));
      if (steerInput === 0) {
        steerInput = THREE.MathUtils.clamp(yawDiff * 2.2, -1, 1);
      }
      throttle = true;
      if (farSmp.curvature < 0.14 && p.speed > 10) {
        wantBoost = true;
      }
    }

    if (p.padBoostTimer > 0) p.padBoostTimer = Math.max(0, p.padBoostTimer - dt);

    const isNitroBoosting = wantBoost && (hackerNitro || p.nitro > 4) && p.speed > 5;
    const isPadBoosting = p.padBoostTimer > 0;
    const boosting = isNitroBoosting || isPadBoosting;
    const slipstreaming = throttle && this.isPlayerSlipstreaming();

    if (hackerNitro) {
      p.nitro = 100;
    } else if (isNitroBoosting) {
      p.nitro = Math.max(0, p.nitro - (24 / (spec.nitroCapacity / 100)) * dt);
    } else {
      p.nitro = Math.min(
        100,
        p.nitro + (wantDrift && Math.abs(p.speed) > 12 ? 22 : slipstreaming ? 10 : 5.5) * dt,
      );
    }

    const activeMaxSpeed =
      maxSpeedMs * (boosting ? 1.25 : 1.0) * (slipstreaming ? 1.07 : 1.0);
    const lowEndPunch = 1 + 0.55 * (1 - Math.min(1, Math.max(0, p.speed) / (maxSpeedMs * 0.55)));
    const accelRate =
      21.0 *
      spec.accelFactor *
      (hackerHyper ? 1.9 : 1.0) *
      lowEndPunch *
      (boosting ? 1.58 : 1.0) *
      (slipstreaming ? 1.25 : 1.0);
    const brakeRate = 46.0;

    if (throttle) {
      p.speed += accelRate * dt;
    } else if (brake) {
      if (p.speed > 1.2) {
        p.speed -= brakeRate * dt;
      } else {
        p.speed -= 14.0 * dt; // Reverse
      }
    } else {
      // Smooth coasting drag
      p.speed = THREE.MathUtils.damp(p.speed, 0, 0.85, dt);
    }

    if (isPadBoosting && p.speed < activeMaxSpeed * 0.94) {
      p.speed = Math.min(activeMaxSpeed, p.speed + 44 * dt);
    }

    // Mild off-road sand slowdown outside asphalt + curbs (bypassed with God Grip)
    const closest = this.track.getClosestSample(p.x, p.z, p.sampleIndex);
    const absLat = Math.abs(closest.lateral);
    const onOffroad = absLat > ROAD_HALF_WIDTH + 0.8;
    if (onOffroad && !hackerGrip) {
      p.speed = THREE.MathUtils.damp(p.speed, Math.min(p.speed, maxSpeedMs * 0.78), 2.2, dt);
    }

    p.speed = THREE.MathUtils.clamp(p.speed, -13, activeMaxSpeed);

    // Progressive, non-twitchy steering with fast self-centering
    let steerLambda = 16.0;
    if (steerInput !== 0) {
      steerLambda = steerInput * p.steerValue < 0 ? 20.0 : 9.0;
    }
    p.steerValue = THREE.MathUtils.damp(p.steerValue, steerInput, steerLambda, dt);

    const speedRatio = Math.min(1, Math.abs(p.speed) / maxSpeedMs);
    const drifting = wantDrift && Math.abs(p.steerValue) > 0.15 && Math.abs(p.speed) > 12;

    // Smooth speed-sensitive turn curve: agile in corners, steady at top speed
    const baseTurnRate = THREE.MathUtils.lerp(1.85, 1.06, speedRatio);
    const driftTurnBoost = drifting ? 1.38 : 1.0;
    const minMoveFactor = Math.min(1, Math.abs(p.speed) / 4.2);
    const turnDir = p.speed >= -0.2 ? 1 : -1;

    const yawRate =
      p.steerValue *
      baseTurnRate *
      spec.handlingFactor *
      (hackerGrip ? 1.35 : 1.0) *
      driftTurnBoost *
      turnDir *
      minMoveFactor;
    p.yaw += yawRate * dt;

    // Controlled visual drift slip angle (body kicks out while trajectory stays crisp)
    const targetDriftSlip = drifting ? p.steerValue * 0.25 : 0;
    p.driftSlip = THREE.MathUtils.damp(p.driftSlip, targetDriftSlip, drifting ? 7.5 : 10.5, dt);

    const targetWheelSteer = p.steerValue * 0.42;
    p.steerAngle = THREE.MathUtils.damp(p.steerAngle, targetWheelSteer, 15, dt);

    const fwdX = Math.sin(p.yaw);
    const fwdZ = Math.cos(p.yaw);

    p.x += fwdX * p.speed * dt;
    p.z += fwdZ * p.speed * dt;

    // Silky guardrail slide (zero freeze/hitstop stutter)
    const postMove = this.track.getClosestSample(p.x, p.z, p.sampleIndex);
    const maxLat = WALL_HALF_WIDTH - 1.35;
    if (Math.abs(postMove.lateral) > maxLat) {
      const sign = Math.sign(postMove.lateral);
      const excess = Math.abs(postMove.lateral) - maxLat;
      p.x -= postMove.sample.right.x * sign * excess;
      p.z -= postMove.sample.right.z * sign * excess;

      const tangentYaw = Math.atan2(postMove.sample.tangent.x, postMove.sample.tangent.z);
      const diff = Math.atan2(Math.sin(tangentYaw - p.yaw), Math.cos(tangentYaw - p.yaw));
      const impactSeverity = Math.min(1, Math.abs(diff) / 1.0);

      if (!hackerGrip) {
        if (Math.abs(p.speed) > 10 && impactSeverity > 0.22) {
          this.audio.playCollision(Math.min(0.85, impactSeverity * 0.7));
          this.shakeIntensity = Math.min(0.45, 0.12 + impactSeverity * 0.28);
        }

        // Gentle speed scrub & smooth alignment along guardrail
        p.speed *= 1 - (0.04 + impactSeverity * 0.14);
        p.yaw += diff * 0.24;
      } else {
        // Hacker God Grip glides along walls with zero speed penalty
        p.yaw += diff * 0.4;
      }
    }

    // Check Boost Pads
    for (const pad of this.track.boostPads) {
      const dx = p.x - pad.pos.x;
      const dz = p.z - pad.pos.z;
      if (dx * dx + dz * dz < pad.radius * pad.radius) {
        if (p.padBoostTimer < 0.9) {
          this.audio.playBoostPad();
          p.nitro = Math.min(100, p.nitro + 24);
        }
        p.padBoostTimer = 1.25;
      }
    }

    // Ground height & suspension pitch/roll
    const groundSample = this.track.getClosestSample(p.x, p.z, p.sampleIndex);
    p.y = THREE.MathUtils.damp(p.y, groundSample.sample.pos.y, 18, dt);

    const targetPitch = (throttle ? -0.025 : brake && p.speed > 2 ? 0.035 : 0) + (boosting ? -0.022 : 0);
    const targetRoll = p.steerValue * Math.min(1, Math.abs(p.speed) / 26) * 0.06;
    p.pitch = THREE.MathUtils.damp(p.pitch, targetPitch, 10, dt);
    p.roll = THREE.MathUtils.damp(p.roll, targetRoll, 10, dt);

    // Visual update + particles + tire skid marks
    p.rig.root.position.set(p.x, p.y, p.z);
    p.rig.root.rotation.set(0, p.yaw + p.driftSlip, 0);
    p.rig.setVisualState({
      steerAngle: p.steerAngle - p.driftSlip * 0.45,
      wheelSpinDelta: (p.speed * dt) / 0.37,
      braking: brake && p.speed > 1.5,
      boosting,
      pitch: p.pitch,
      roll: p.roll,
    });

    this.skidCooldown = Math.max(0, this.skidCooldown - dt);
    if (drifting && !onOffroad && this.skidCooldown <= 0) {
      this.spawnSkidPair(p.x, p.y, p.z, p.yaw + p.driftSlip);
      this.skidCooldown = 0.045;
    }

    if (drifting && Math.random() < 0.78 * this.particleDensity) {
      const smokeX = p.x - fwdX * 1.45 + (Math.random() - 0.5) * 1.4;
      const smokeZ = p.z - fwdZ * 1.45 + (Math.random() - 0.5) * 1.4;
      this.spawnParticle(smokeX, p.y + 0.25, smokeZ, 0, 1.1, 0, 0.85, 0.85, 0.88, 0.45);
    }
    if ((boosting || (isHacker && p.speed > 24)) && Math.random() < this.particleDensity) {
      const exX = p.x - fwdX * 2.2 + (Math.random() - 0.5) * 0.6;
      const exZ = p.z - fwdZ * 2.2 + (Math.random() - 0.5) * 0.6;
      this.spawnParticle(
        exX,
        p.y + 0.35,
        exZ,
        -fwdX * 8,
        0.5,
        -fwdZ * 8,
        isHacker ? 0.1 : isPadBoosting ? 0.98 : 0.25,
        isHacker ? 0.98 : 0.82,
        isHacker ? 0.52 : 1.0,
        0.24,
      );
    }

    this.updateTrackProgress(p);

    // Wrong-way check
    const dot = fwdX * groundSample.sample.tangent.x + fwdZ * groundSample.sample.tangent.z;
    const wrongWay = dot < -0.35 && p.speed > 5;

    return { drifting, boosting, braking: brake, wrongWay, slipstreaming };
  }

  private stepAiRacer(r: RacerEntity, dt: number): void {
    if (this.hackerMode.enabled && this.hackerMode.freezeRivals) {
      r.speed = THREE.MathUtils.damp(r.speed, 0, 8, dt);
      r.rig.setVisualState({
        steerAngle: r.steerAngle,
        wheelSpinDelta: (r.speed * dt) / 0.37,
        braking: true,
        boosting: false,
        pitch: 0,
        roll: 0,
      });
      return;
    }

    const N = this.track.samples.length;
    const playerProgress = this.racers[0].totalProgress;

    // Look ahead 12 samples along track with dynamic weaving line
    const lookIdx = (r.sampleIndex + 12) % N;
    const lookSmp = this.track.samples[lookIdx];
    const farSmp = this.track.samples[(r.sampleIndex + 26) % N];
    const dynamicLane = THREE.MathUtils.clamp(
      r.aiTargetLane + Math.sin(this.raceElapsedMs * 0.00055 + r.aiSpeedSkill * 12) * 2.2,
      -5.8,
      5.8,
    );

    const targetX = lookSmp.pos.x + lookSmp.right.x * dynamicLane;
    const targetZ = lookSmp.pos.z + lookSmp.right.z * dynamicLane;

    const dx = targetX - r.x;
    const dz = targetZ - r.z;
    const desiredYaw = Math.atan2(dx, dz);
    const yawDiff = Math.atan2(Math.sin(desiredYaw - r.yaw), Math.cos(desiredYaw - r.yaw));

    r.yaw += THREE.MathUtils.clamp(yawDiff, -2.5 * dt, 2.5 * dt);
    r.steerAngle = THREE.MathUtils.damp(r.steerAngle, THREE.MathUtils.clamp(yawDiff * 0.9, -0.4, 0.4), 10, dt);

    // Adaptive cornering speed + gentle rubber-banding for exciting pack racing
    const baseMax = (this.selectedSpec.topSpeedKmh / 3.6) * WORLD_SPEED_SCALE * r.aiSpeedSkill;
    const cornerPenalty = Math.min(0.32, farSmp.curvature * 1.15);
    const progressGap = playerProgress - r.totalProgress;
    const rubberBand = THREE.MathUtils.clamp(progressGap * 16, -4.5, 6.5);
    const targetSpeed = Math.max(18, baseMax * (1 - cornerPenalty) + rubberBand);

    r.speed = THREE.MathUtils.damp(r.speed, targetSpeed, 1.8, dt);

    const fwdX = Math.sin(r.yaw);
    const fwdZ = Math.cos(r.yaw);
    r.x += fwdX * r.speed * dt;
    r.z += fwdZ * r.speed * dt;

    const closest = this.track.getClosestSample(r.x, r.z, r.sampleIndex);
    r.y = THREE.MathUtils.damp(r.y, closest.sample.pos.y, 18, dt);

    const maxLat = WALL_HALF_WIDTH - 1.5;
    if (Math.abs(closest.lateral) > maxLat) {
      const sign = Math.sign(closest.lateral);
      const excess = Math.abs(closest.lateral) - maxLat;
      r.x -= closest.sample.right.x * sign * excess;
      r.z -= closest.sample.right.z * sign * excess;
    }

    r.rig.root.position.set(r.x, r.y, r.z);
    r.rig.root.rotation.set(0, r.yaw, 0);
    r.rig.setVisualState({
      steerAngle: r.steerAngle,
      wheelSpinDelta: (r.speed * dt) / 0.37,
      braking: cornerPenalty > 0.16,
      boosting: progressGap > 0.14,
      pitch: 0,
      roll: THREE.MathUtils.clamp(-yawDiff * 0.08, -0.05, 0.05),
    });

    this.updateTrackProgress(r);
  }

  private updateRemoteRacers(dt: number): void {
    for (const r of this.remoteRacers.values()) {
      r.x = THREE.MathUtils.damp(r.x, r.targetX, 16, dt);
      r.y = THREE.MathUtils.damp(r.y, r.targetY, 16, dt);
      r.z = THREE.MathUtils.damp(r.z, r.targetZ, 16, dt);
      r.yaw = dampAngle(r.yaw, r.targetYaw, 16, dt);
      r.driftSlip = THREE.MathUtils.damp(r.driftSlip, r.targetDriftSlip, 12, dt);
      r.speed = THREE.MathUtils.damp(r.speed, r.targetSpeed, 12, dt);
      r.steerAngle = THREE.MathUtils.damp(r.steerAngle, r.targetSteerAngle, 14, dt);

      r.rig.root.position.set(r.x, r.y, r.z);
      r.rig.root.rotation.set(0, r.yaw + r.driftSlip, 0);
      r.rig.setVisualState({
        steerAngle: r.steerAngle,
        wheelSpinDelta: (r.speed * dt) / 0.37,
        braking: r.braking,
        boosting: r.boosting,
        pitch: 0,
        roll: r.steerAngle * 0.1,
      });
    }
  }

  private resolveCarCollisions(): void {
    const minDist = 2.65;

    if (this.isLanMode) {
      const p = this.racers[0];
      for (const remote of this.remoteRacers.values()) {
        const dx = remote.x - p.x;
        const dz = remote.z - p.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = minDist - dist;
          p.x -= nx * overlap * 0.6;
          p.z -= nz * overlap * 0.6;
          const relSpeed = Math.abs(p.speed - remote.speed);
          if (relSpeed > 4) {
            this.audio.playCollision(Math.min(1, relSpeed / 35));
            this.shakeIntensity = Math.min(0.5, 0.15 + relSpeed * 0.012);
            p.speed *= 0.92;
          }
        }
      }
      return;
    }

    for (let i = 0; i < this.racers.length; i++) {
      for (let j = i + 1; j < this.racers.length; j++) {
        const a = this.racers[i];
        const b = this.racers[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = (minDist - dist) * 0.52;
          a.x -= nx * overlap;
          a.z -= nz * overlap;
          b.x += nx * overlap;
          b.z += nz * overlap;

          const relSpeed = Math.abs(a.speed - b.speed);
          if ((a.isPlayer || b.isPlayer) && relSpeed > 4) {
            if (this.hackerMode.enabled && this.hackerMode.godGrip) {
              const rival = a.isPlayer ? b : a;
              rival.speed *= 0.6;
            } else {
              this.audio.playCollision(Math.min(1, relSpeed / 35));
              this.shakeIntensity = Math.min(0.7, 0.2 + relSpeed * 0.015);
              this.hitstopTimer = 0.032;
              a.speed *= 0.9;
              b.speed *= 0.9;
            }
          }
        }
      }
    }
  }

  private updateCamera(dt: number): void {
    const p = this.racers[0];

    if (this.phase === 'title') {
      this.elapsedTitleTime += dt;
      const angle = this.elapsedTitleTime * 0.24 + p.yaw + 0.55;
      const radius = 8.4;
      const desiredX = p.x + Math.sin(angle) * radius;
      const desiredZ = p.z + Math.cos(angle) * radius;
      const desiredY = p.y + 2.7 + Math.sin(this.elapsedTitleTime * 0.5) * 0.35;

      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, desiredX, 6, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredY, 6, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, desiredZ, 6, dt);

      this.camTarget.set(p.x, p.y + 0.85, p.z);
      this.camera.position.copy(this.camPos);
      this.camera.lookAt(this.camTarget);
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 54, 5, dt);
      this.camera.updateProjectionMatrix();
      return;
    }

    const yawLambda = this.cameraMode === 'hood' ? 24 : 9.5;
    this.camYaw = dampAngle(this.camYaw, p.yaw, yawLambda, dt);
    const camFwdX = Math.sin(this.camYaw);
    const camFwdZ = Math.cos(this.camYaw);
    const speedRatio = Math.min(
      1.2,
      Math.abs(p.speed) / ((this.selectedSpec.topSpeedKmh / 3.6) * WORLD_SPEED_SCALE),
    );

    let backDist = 7.4;
    let height = 2.95;
    let lookAhead = 10.5;

    if (this.cameraMode === 'far') {
      backDist = 10.6;
      height = 4.1;
      lookAhead = 12.0;
    } else if (this.cameraMode === 'hood') {
      backDist = -0.35;
      height = 1.48;
      lookAhead = 14.0;
    }

    const desiredX = p.x - camFwdX * backDist;
    const desiredZ = p.z - camFwdZ * backDist;
    const desiredY = p.y + height;

    const posLambda = this.cameraMode === 'hood' ? 32 : 16;
    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, desiredX, posLambda, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, desiredY, posLambda, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, desiredZ, posLambda, dt);

    const tX = p.x + camFwdX * lookAhead;
    const tY = p.y + (this.cameraMode === 'hood' ? 1.25 : 1.32);
    const tZ = p.z + camFwdZ * lookAhead;
    this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, tX, 20, dt);
    this.camTarget.y = THREE.MathUtils.damp(this.camTarget.y, tY, 20, dt);
    this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, tZ, 20, dt);

    // Decaying camera shake on collisions
    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.005) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = THREE.MathUtils.damp(this.shakeIntensity, 0, 12, dt);
    }

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camTarget);

    // Subtle speed FOV widening & turn roll
    const targetFov = 60 + speedRatio * 15 + (p.padBoostTimer > 0 ? 5 : 0);
    this.camFov = THREE.MathUtils.damp(this.camFov, targetFov, 7, dt);
    if (Math.abs(this.camera.fov - this.camFov) > 0.05) {
      this.camera.fov = this.camFov;
      this.camera.updateProjectionMatrix();
    }

    const targetRoll = -p.steerAngle * 0.065 * Math.min(1, speedRatio);
    this.camRoll = THREE.MathUtils.damp(this.camRoll, targetRoll, 9, dt);
    this.camera.rotateZ(this.camRoll);

    // Keep shadow frustum centered on player car for razor-sharp shadows everywhere on circuit
    this.keyLight.position.set(p.x + 55, p.y + 80, p.z + 40);
    this.keyLight.target.position.set(p.x, p.y, p.z);
    this.keyLight.target.updateMatrixWorld();
  }

  private getPlayerRank(): number {
    const playerProg = this.racers[0].totalProgress;
    let rank = 1;
    if (this.isLanMode) {
      for (const remote of this.remoteRacers.values()) {
        if (remote.totalProgress > playerProg) rank++;
      }
      return rank;
    }
    for (let i = 1; i < this.racers.length; i++) {
      if (this.racers[i].totalProgress > playerProg) rank++;
    }
    return rank;
  }

  private emitHud(wrongWay = false, drifting = false, boosting = false, slipstreaming = false): void {
    const p = this.racers[0];
    const speedKmh = Math.round((Math.abs(p.speed) / WORLD_SPEED_SCALE) * 3.6);
    const maxKmh = this.selectedSpec.topSpeedKmh;
    const speedNorm = Math.min(1, speedKmh / maxKmh);
    const gear = speedKmh < 5 ? 1 : Math.min(6, Math.floor(speedNorm * 5.6) + 1);
    const rpmRatio = Math.min(1, ((speedNorm * 5.6) % 1) * 0.65 + 0.35 * speedNorm + (boosting ? 0.12 : 0));

    const lap = Math.min(TOTAL_LAPS, Math.max(1, Math.floor(p.totalProgress) + 1));

    const dots: MinimapDot[] = [];
    const pPt = this.track.worldToMinimap(p.x, p.z);
    dots.push({ id: p.id, x: pPt.x, y: pPt.y, isPlayer: true, color: p.colorCss });

    if (this.isLanMode) {
      for (const remote of this.remoteRacers.values()) {
        const pt = this.track.worldToMinimap(remote.x, remote.z);
        dots.push({ id: remote.id, x: pt.x, y: pt.y, isPlayer: false, color: remote.colorCss });
      }
    } else {
      for (let i = 1; i < this.racers.length; i++) {
        const r = this.racers[i];
        const pt = this.track.worldToMinimap(r.x, r.z);
        dots.push({ id: r.id, x: pt.x, y: pt.y, isPlayer: false, color: r.colorCss });
      }
    }

    const totalRacers = this.isLanMode ? 1 + this.remoteRacers.size : this.racers.length;

    this.callbacks.onTelemetry({
      speedKmh,
      rpmRatio,
      gear,
      nitro: Math.round(p.nitro),
      isBoosting: boosting,
      isDrifting: drifting,
      slipstreaming,
      lap,
      totalLaps: TOTAL_LAPS,
      rank: this.getPlayerRank(),
      totalRacers,
      currentLapMs: Math.max(0, this.raceElapsedMs - this.currentLapStartMs),
      lastLapMs: this.lastLapMs,
      bestLapMs: this.bestLapMs,
      totalTimeMs: this.raceElapsedMs,
      countdownValue: Math.max(0, Math.ceil(this.countdownTimer)),
      wrongWay,
      cameraMode: this.cameraMode,
      minimapDots: dots,
      hackerMode: { ...this.hackerMode },
      isLanMode: this.isLanMode,
    });
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    // Animate boost pad neon chevrons smoothly forward
    this.textures.boostPadMap.offset.y = (this.textures.boostPadMap.offset.y - dt * 1.45) % 1;

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const ceilVal = Math.max(0, Math.ceil(this.countdownTimer));
      if (ceilVal < this.lastCountdownInt) {
        this.lastCountdownInt = ceilVal;
        if (ceilVal >= 1 && ceilVal <= 3) {
          this.setStartLightsState(4 - ceilVal, false);
          this.audio.playCountdownTone(false);
        } else if (ceilVal === 0) {
          this.setStartLightsState(3, true);
          this.audio.playCountdownTone(true);
          this.phase = 'playing';
          this.callbacks.onPhaseChange('playing');
        }
        this.emitHud();
      }
      this.updateCamera(dt);
    } else if (this.phase === 'playing') {
      if (this.hitstopTimer > 0) {
        this.hitstopTimer -= dt;
      } else {
        this.raceElapsedMs += dt * 1000;
        const playerState = this.stepPlayerPhysics(dt);
        if (this.isLanMode) {
          this.updateRemoteRacers(dt);
        } else {
          for (let i = 1; i < this.racers.length; i++) {
            this.stepAiRacer(this.racers[i], dt);
          }
        }
        this.resolveCarCollisions();
        this.updateParticles(dt);

        // Emit local state to LAN server at ~25Hz
        const p = this.racers[0];
        if (this.isLanMode && this.lanHooks) {
          this.lanSendAccum += dt;
          if (this.lanSendAccum >= 0.04) {
            this.lanSendAccum = 0;
            this.lanHooks.onSendState({
              x: p.x,
              y: p.y,
              z: p.z,
              yaw: p.yaw,
              driftSlip: p.driftSlip,
              speed: p.speed,
              steerAngle: p.steerAngle,
              braking: playerState.braking,
              boosting: playerState.boosting,
              totalProgress: p.totalProgress,
              lap: Math.min(TOTAL_LAPS, Math.max(1, Math.floor(p.totalProgress) + 1)),
            });
          }
        }

        // Check lap completion & race finish
        const currentLap = Math.floor(p.totalProgress) + 1;
        if (currentLap > this.lastCompletedLap) {
          const lapDuration = this.raceElapsedMs - this.currentLapStartMs;
          let isNewRecord = false;
          if (lapDuration > 4000) {
            this.lastLapMs = lapDuration;
          }
          if (lapDuration > 4000 && (this.bestLapMs === null || lapDuration < this.bestLapMs)) {
            this.bestLapMs = lapDuration;
            localStorage.setItem(BEST_LAP_STORAGE_KEY, String(Math.round(lapDuration)));
            isNewRecord = true;
          }
          this.currentLapStartMs = this.raceElapsedMs;
          this.lastCompletedLap = currentLap;

          if (currentLap > TOTAL_LAPS) {
            this.phase = 'finished';
            this.audio.updateDriving({ active: false, speedRatio: 0, rpmRatio: 0, drifting: false, boosting: false });
            this.audio.playLapFanfare(true);
            if (this.isLanMode && this.lanHooks) {
              this.lanHooks.onSendFinish(this.raceElapsedMs, this.bestLapMs);
            }
            this.callbacks.onPhaseChange('finished');
            this.callbacks.onFinish({
              rank: this.getPlayerRank(),
              totalRacers: this.isLanMode ? 1 + this.remoteRacers.size : this.racers.length,
              totalTimeMs: this.raceElapsedMs,
              bestLapMs: this.bestLapMs,
              isNewRecord,
            });
          } else {
            this.audio.playLapFanfare(false);
          }
        }

        const speedRatio = Math.min(
          1,
          Math.abs(p.speed) / ((this.selectedSpec.topSpeedKmh / 3.6) * WORLD_SPEED_SCALE),
        );
        const rpmRatio = Math.min(1, ((speedRatio * 5.2) % 1) * 0.6 + 0.4 * speedRatio);
        this.audio.updateDriving({
          active: true,
          speedRatio,
          rpmRatio,
          drifting: playerState.drifting,
          boosting: playerState.boosting,
        });

        this.hudEmitAccum += dt;
        if (this.hudEmitAccum >= 0.05) {
          this.hudEmitAccum = 0;
          this.emitHud(
            playerState.wrongWay,
            playerState.drifting,
            playerState.boosting,
            playerState.slipstreaming,
          );
        }
      }
      this.updateCamera(dt);
    } else if (this.phase === 'title') {
      this.updateCamera(dt);
    } else {
      // Paused or Finished: keep interpolating remote racers in LAN mode
      if (this.isLanMode) {
        if (this.phase === 'paused') {
          this.raceElapsedMs += dt * 1000;
        }
        this.updateRemoteRacers(dt);
      }
      this.updateCamera(dt);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame();
  };

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    const dpr = window.devicePixelRatio || 1;
    const pr =
      this.graphicsQuality === 'high'
        ? this.isSoftwareGl
          ? 1.15
          : Math.min(dpr, 2)
        : this.graphicsQuality === 'medium'
          ? this.isSoftwareGl
            ? 1
            : Math.min(dpr, 1.35)
          : this.isSoftwareGl
            ? 0.85
            : 1;
    this.renderer.setPixelRatio(pr);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const targetTag = (e.target as HTMLElement | null)?.tagName;
    const isTypingInput = targetTag === 'INPUT' || targetTag === 'TEXTAREA';

    if (
      !isTypingInput &&
      (this.phase === 'playing' || this.phase === 'countdown') &&
      (e.code === 'Space' || e.code.startsWith('Arrow'))
    ) {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (!isTypingInput && (this.phase === 'playing' || this.phase === 'countdown')) {
      const keyChar = e.key.toLowerCase();
      const isV = e.code === 'KeyV' || keyChar === 'v';
      const isI = e.code === 'KeyI' || keyChar === 'i';
      const isP = e.code === 'KeyP' || keyChar === 'p';
      const isDrivingKey =
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code.startsWith('Arrow') ||
        e.code === 'Space' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'KeyC' ||
        e.code === 'KeyR';

      const now = performance.now();
      if (now - this.cheatSeqLastTime > 3000) {
        this.cheatSeqStep = 0;
      }

      if (this.cheatSeqStep === 0 && isV) {
        this.cheatSeqStep = 1;
        this.cheatSeqLastTime = now;
      } else if (this.cheatSeqStep === 1 && isI) {
        this.cheatSeqStep = 2;
        this.cheatSeqLastTime = now;
      } else if (this.cheatSeqStep === 2 && isP) {
        this.cheatSeqStep = 0;
        this.toggleHackerMode();
      } else if (!isDrivingKey && !e.repeat) {
        this.cheatSeqStep = isV ? 1 : 0;
        this.cheatSeqLastTime = now;
      }

      if (this.hackerMode.enabled && !e.repeat) {
        if (e.code === 'Digit1' || e.code === 'Numpad1') {
          this.setHackerOption('infiniteNitro');
        } else if (e.code === 'Digit2' || e.code === 'Numpad2') {
          this.setHackerOption('hyperSpeed');
        } else if (e.code === 'Digit3' || e.code === 'Numpad3') {
          this.setHackerOption('godGrip');
        } else if (e.code === 'Digit4' || e.code === 'Numpad4') {
          this.setHackerOption('autoPilot');
        } else if (e.code === 'Digit5' || e.code === 'Numpad5') {
          if (!this.isLanMode) this.setHackerOption('freezeRivals');
        } else if (e.code === 'Digit6' || e.code === 'Numpad6') {
          this.hackerSkipLap();
        }
      }
    }

    if (e.code === 'Escape') {
      if (this.phase === 'playing' || this.phase === 'paused') {
        this.togglePause();
      }
    } else if (!isTypingInput && e.code === 'KeyC' && (this.phase === 'playing' || this.phase === 'countdown')) {
      this.cycleCamera();
      this.emitHud();
    } else if (!isTypingInput && e.code === 'KeyR' && this.phase === 'playing') {
      this.resetPlayerToTrack();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
    this.touchInput = {
      left: false,
      right: false,
      throttle: false,
      brake: false,
      boost: false,
      drift: false,
    };
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
  };

  private handleContextRestored = (): void => {
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.audio.dispose();
    this.textures.dispose();

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.InstancedMesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material?.dispose();
        }
      }
    });

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    this.renderer.dispose();
  }
}
