export type GamePhase = 'title' | 'countdown' | 'playing' | 'paused' | 'finished';

export type CameraMode = 'chase' | 'far' | 'hood';

export type ControlDevice = 'pc' | 'mobile';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type PlayMode = 'solo' | 'lan';

export interface LanPlayerInfo {
  id: string;
  slot: number;
  label: string;
  carId: string;
  isHost: boolean;
  finished: boolean;
  finishRank: number | null;
}

export interface LanLobbyState {
  connected: boolean;
  serverUrl: string | null;
  code: string | null;
  playerId: string | null;
  hostId: string | null;
  status: 'idle' | 'waiting' | 'playing' | 'finished';
  players: LanPlayerInfo[];
  error: string | null;
}

export interface RemoteRacerState {
  id: string;
  slot: number;
  carId: string;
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
  finished: boolean;
  finishRank: number | null;
}

export interface CarSpec {
  id: string;
  nameAr: string;
  taglineAr: string;
  primaryHex: number;
  accentHex: number;
  cssColor: string;
  topSpeedKmh: number;
  accelFactor: number;
  handlingFactor: number;
  nitroCapacity: number;
  stats: {
    speed: number; // 1-100
    accel: number; // 1-100
    handling: number; // 1-100
  };
}

export const CAR_SPECS: CarSpec[] = [
  {
    id: 'falcon',
    nameAr: 'صقر الصحراء',
    taglineAr: 'توازن مثالي على المنعطفات',
    primaryHex: 0xdc2626,
    accentHex: 0xfbbf24,
    cssColor: '#dc2626',
    topSpeedKmh: 245,
    accelFactor: 1.04,
    handlingFactor: 1.05,
    nitroCapacity: 100,
    stats: { speed: 88, accel: 86, handling: 90 },
  },
  {
    id: 'lightning',
    nameAr: 'برق النيون',
    taglineAr: 'تسارع خاطف وتحكم حاد',
    primaryHex: 0x0284c7,
    accentHex: 0x22d3ee,
    cssColor: '#0284c7',
    topSpeedKmh: 238,
    accelFactor: 1.14,
    handlingFactor: 1.15,
    nitroCapacity: 105,
    stats: { speed: 84, accel: 96, handling: 95 },
  },
  {
    id: 'tiger',
    nameAr: 'نمر الذهب',
    taglineAr: 'أعلى سرعة قصوى وتوربو ممتد',
    primaryHex: 0xd97706,
    accentHex: 0xfef08a,
    cssColor: '#d97706',
    topSpeedKmh: 260,
    accelFactor: 0.98,
    handlingFactor: 0.96,
    nitroCapacity: 125,
    stats: { speed: 97, accel: 82, handling: 82 },
  },
  {
    id: 'emerald',
    nameAr: 'عاصفة الزمرد',
    taglineAr: 'انطلاق صاروخي وثبات عالي',
    primaryHex: 0x059669,
    accentHex: 0xa3e635,
    cssColor: '#059669',
    topSpeedKmh: 250,
    accelFactor: 1.12,
    handlingFactor: 1.1,
    nitroCapacity: 112,
    stats: { speed: 91, accel: 94, handling: 92 },
  },
];

export interface MinimapDot {
  id: string;
  x: number; // normalized 0..100
  y: number; // normalized 0..100
  isPlayer: boolean;
  color: string;
}

export interface HackerModeState {
  enabled: boolean;
  infiniteNitro: boolean;
  hyperSpeed: boolean;
  godGrip: boolean;
  autoPilot: boolean;
  freezeRivals: boolean;
}

export const DEFAULT_HACKER_STATE: HackerModeState = {
  enabled: false,
  infiniteNitro: true,
  hyperSpeed: true,
  godGrip: true,
  autoPilot: false,
  freezeRivals: false,
};

export interface HudTelemetry {
  speedKmh: number;
  rpmRatio: number;
  gear: number;
  nitro: number; // 0..100
  isBoosting: boolean;
  isDrifting: boolean;
  slipstreaming: boolean;
  lap: number;
  totalLaps: number;
  rank: number;
  totalRacers: number;
  currentLapMs: number;
  lastLapMs: number | null;
  bestLapMs: number | null;
  totalTimeMs: number;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  wrongWay: boolean;
  cameraMode: CameraMode;
  minimapDots: MinimapDot[];
  hackerMode: HackerModeState;
  isLanMode: boolean;
}

export interface RaceResult {
  rank: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  isNewRecord: boolean;
}

export interface TouchInputState {
  left: boolean;
  right: boolean;
  throttle: boolean;
  brake: boolean;
  boost: boolean;
  drift: boolean;
}
