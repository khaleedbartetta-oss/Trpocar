import { useCallback, useEffect, useRef, useState } from 'react';
import { RaceModal } from './components/RaceModal';
import { RacingHud } from './components/RacingHud';
import { TitleScreen } from './components/TitleScreen';
import { LanClient } from './game/lanClient';
import { RacingEngine } from './game/RacingEngine';
import {
  CAR_SPECS,
  CarSpec,
  ControlDevice,
  DEFAULT_HACKER_STATE,
  GamePhase,
  GraphicsQuality,
  HackerModeState,
  HudTelemetry,
  LanLobbyState,
  PlayMode,
  RaceResult,
  TouchInputState,
} from './game/types';

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpmRatio: 0,
  gear: 1,
  nitro: 100,
  isBoosting: false,
  isDrifting: false,
  slipstreaming: false,
  lap: 1,
  totalLaps: 3,
  rank: 4,
  totalRacers: 4,
  currentLapMs: 0,
  lastLapMs: null,
  bestLapMs: null,
  totalTimeMs: 0,
  countdownValue: 3,
  wrongWay: false,
  cameraMode: 'chase',
  minimapDots: [],
  hackerMode: { ...DEFAULT_HACKER_STATE },
  isLanMode: false,
};

const INITIAL_LOBBY: LanLobbyState = {
  connected: false,
  serverUrl: null,
  code: null,
  playerId: null,
  hostId: null,
  status: 'idle',
  players: [],
  error: null,
};

const GRAPHICS_STORAGE_KEY = 'turbo_asphalt_graphics';
const SERVER_URL_STORAGE_KEY = 'turbo_linked_server_url';

function detectInitialLinkedServerUrl(): string {
  if (typeof window === 'undefined') return '';
  const queryUrl = new URLSearchParams(window.location.search).get('server');
  if (queryUrl && queryUrl.trim()) {
    return queryUrl.trim();
  }
  const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY);
  if (saved && saved.trim()) {
    return saved.trim();
  }
  const envUrl = import.meta.env.VITE_TURBO_SERVER_URL as string | undefined;
  return envUrl ? envUrl.trim() : '';
}

function detectDefaultControlDevice(): ControlDevice {
  if (typeof window === 'undefined') return 'pc';
  const isTouch =
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    window.innerWidth < 768;
  return isTouch ? 'mobile' : 'pc';
}

function detectDefaultGraphicsQuality(): GraphicsQuality {
  if (typeof window === 'undefined') return 'high';
  const saved = localStorage.getItem(GRAPHICS_STORAGE_KEY);
  if (saved === 'low' || saved === 'medium' || saved === 'high') {
    return saved;
  }
  return detectDefaultControlDevice() === 'pc' ? 'high' : 'medium';
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const lanRef = useRef<LanClient | null>(null);

  const [phase, setPhase] = useState<GamePhase>('title');
  const [selectedCar, setSelectedCar] = useState<CarSpec>(CAR_SPECS[0]);
  const [controlDevice, setControlDevice] = useState<ControlDevice>(detectDefaultControlDevice);
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(detectDefaultGraphicsQuality);
  const [playMode, setPlayMode] = useState<PlayMode>('solo');
  const [lanLobby, setLanLobby] = useState<LanLobbyState>(INITIAL_LOBBY);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [raceResult, setRaceResult] = useState<RaceResult | null>(null);
  const [minimapPath, setMinimapPath] = useState<string>('');
  const [muted, setMuted] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(1.0);
  const [webglError, setWebglError] = useState<boolean>(false);

  const prevLobbyStatusRef = useRef<LanLobbyState['status']>('idle');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let engine: RacingEngine | null = null;
    try {
      engine = new RacingEngine(container, {
        onPhaseChange: (nextPhase) => setPhase(nextPhase),
        onTelemetry: (data) => setTelemetry(data),
        onFinish: (result) => setRaceResult(result),
      });
      engine.setGraphicsQuality(detectDefaultGraphicsQuality());
      setVolume(engine.audio.getVolume());
      engineRef.current = engine;
      setMinimapPath(engine.getMinimapPath());
    } catch {
      setWebglError(true);
      return undefined;
    }

    const lan = new LanClient({
      onLobbyChange: (nextLobby) => {
        const prevStatus = prevLobbyStatusRef.current;
        prevLobbyStatusRef.current = nextLobby.status;
        setLanLobby(nextLobby);
        engineRef.current?.syncLanPlayers(nextLobby.players);
        if (
          (prevStatus === 'playing' || prevStatus === 'finished') &&
          nextLobby.status === 'waiting' &&
          nextLobby.code
        ) {
          setRaceResult(null);
          engineRef.current?.returnToLobbyKeepLan();
        }
      },
      onRaceStart: (players) => {
        const eng = engineRef.current;
        const localId = lanRef.current?.getLobby().playerId;
        if (!eng || !localId) return;
        setRaceResult(null);
        eng.startLanRace(localId, players, {
          onSendState: (state) => lanRef.current?.sendRaceState(state),
          onSendFinish: (totalTimeMs, bestLapMs) =>
            lanRef.current?.sendFinish(totalTimeMs, bestLapMs),
        });
      },
      onRemoteStates: (states) => {
        engineRef.current?.applyRemoteStates(states);
      },
      onPlayerFinished: ({ playerId, finishRank }) => {
        const localId = lanRef.current?.getLobby().playerId;
        if (playerId === localId && typeof finishRank === 'number') {
          setRaceResult((prev) => (prev ? { ...prev, rank: finishRank } : prev));
        }
      },
    });
    lanRef.current = lan;

    return () => {
      lan.dispose();
      lanRef.current = null;
      engine?.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectCar = useCallback((spec: CarSpec) => {
    setSelectedCar(spec);
    engineRef.current?.setCarSpec(spec);
    lanRef.current?.selectCar(spec.id);
  }, []);

  const handleSelectPlayMode = useCallback((mode: PlayMode) => {
    setPlayMode(mode);
    if (mode === 'solo') {
      lanRef.current?.leaveRoom();
    }
  }, []);

  const handleStartSolo = useCallback(() => {
    setRaceResult(null);
    engineRef.current?.startRace();
  }, []);

  const handleCreateLanRoom = useCallback(() => {
    lanRef.current?.createRoom(selectedCar.id);
  }, [selectedCar.id]);

  const handleJoinLanRoom = useCallback(
    (code: string) => {
      lanRef.current?.joinRoom(code, selectedCar.id);
    },
    [selectedCar.id],
  );

  const handleStartLanRace = useCallback(() => {
    lanRef.current?.startRace();
  }, []);

  const handleLeaveLanRoom = useCallback(() => {
    lanRef.current?.leaveRoom();
  }, []);

  const handleToggleMute = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.audio.unlock();
    const nextMuted = !eng.audio.isMuted();
    eng.audio.setMuted(nextMuted);
    setMuted(nextMuted);
  }, []);

  const handleChangeVolume = useCallback((nextVol: number) => {
    const eng = engineRef.current;
    setVolume(nextVol);
    setMuted(nextVol <= 0.001);
    if (!eng) return;
    eng.audio.unlock();
    eng.audio.setVolume(nextVol);
    if (nextVol <= 0.001) {
      eng.audio.setMuted(true);
    }
  }, []);

  const handleSelectGraphicsQuality = useCallback((quality: GraphicsQuality) => {
    setGraphicsQuality(quality);
    localStorage.setItem(GRAPHICS_STORAGE_KEY, quality);
    engineRef.current?.setGraphicsQuality(quality);
  }, []);

  const handleSelectControlDevice = useCallback((device: ControlDevice) => {
    setControlDevice(device);
    if (!localStorage.getItem(GRAPHICS_STORAGE_KEY)) {
      const autoQuality: GraphicsQuality = device === 'pc' ? 'high' : 'medium';
      setGraphicsQuality(autoQuality);
      engineRef.current?.setGraphicsQuality(autoQuality);
    }
  }, []);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.togglePause();
  }, []);

  const handleExitToTitle = useCallback(() => {
    setRaceResult(null);
    if (playMode === 'lan') {
      const lobby = lanRef.current?.getLobby();
      if (lobby?.playerId && lobby.hostId === lobby.playerId) {
        lanRef.current?.requestRematch();
      } else if (phase === 'paused') {
        lanRef.current?.leaveRoom();
      }
    }
    engineRef.current?.returnToTitle();
  }, [playMode, phase]);

  const handleTouchChange = useCallback((patch: Partial<TouchInputState>) => {
    engineRef.current?.setTouchInput(patch);
  }, []);

  const handleToggleHackerOption = useCallback(
    (option: keyof Omit<HackerModeState, 'enabled'>) => {
      engineRef.current?.setHackerOption(option);
    },
    [],
  );

  const handleHackerSkipLap = useCallback(() => {
    engineRef.current?.hackerSkipLap();
  }, []);

  const handleDisableHackerMode = useCallback(() => {
    engineRef.current?.toggleHackerMode(false);
  }, []);

  const handleSubmitCheatCode = useCallback((code: string) => {
    return engineRef.current?.submitCheatCode(code) ?? false;
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        phase === 'title' &&
        playMode === 'solo' &&
        (e.code === 'Enter' || e.code === 'Space')
      ) {
        e.preventDefault();
        handleStartSolo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, playMode, handleStartSolo]);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#090d16]">
      {/* Isolated WebGL Mount Container (never re-rendered by HUD state) */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center p-6 bg-[#090d16]">
          <div className="max-w-md bg-slate-900 border border-white/15 rounded-2xl p-6 text-center">
            <h1 className="text-xl font-bold text-white">تعذر تشغيل العرض ثلاثي الأبعاد</h1>
            <p className="text-sm text-slate-300 mt-2">
              متصفحك الحالي لا يدعم WebGL أو تم تعطيل تسريع الرسوميات. يرجى تفعيل WebGL وإعادة المحاولة.
            </p>
          </div>
        </div>
      )}

      {!webglError && phase === 'title' && (
        <TitleScreen
          selectedCar={selectedCar}
          onSelectCar={handleSelectCar}
          controlDevice={controlDevice}
          onSelectControlDevice={handleSelectControlDevice}
          graphicsQuality={graphicsQuality}
          onSelectGraphicsQuality={handleSelectGraphicsQuality}
          playMode={playMode}
          onSelectPlayMode={handleSelectPlayMode}
          lanLobby={lanLobby}
          onCreateLanRoom={handleCreateLanRoom}
          onJoinLanRoom={handleJoinLanRoom}
          onStartLanRace={handleStartLanRace}
          onLeaveLanRoom={handleLeaveLanRoom}
          onStartSolo={handleStartSolo}
          bestLapMs={telemetry.bestLapMs}
          muted={muted}
          volume={volume}
          onChangeVolume={handleChangeVolume}
          onToggleMute={handleToggleMute}
        />
      )}

      {!webglError && phase !== 'title' && (
        <RacingHud
          phase={phase}
          controlDevice={controlDevice}
          telemetry={telemetry}
          minimapPath={minimapPath}
          cameraMode={telemetry.cameraMode}
          muted={muted}
          onToggleMute={handleToggleMute}
          onCycleCamera={handleCycleCamera}
          onPause={handlePause}
          onTouchChange={handleTouchChange}
          onToggleHackerOption={handleToggleHackerOption}
          onHackerSkipLap={handleHackerSkipLap}
          onDisableHackerMode={handleDisableHackerMode}
        />
      )}

      {!webglError && (
        <RaceModal
          phase={phase}
          playMode={playMode}
          isLanHost={Boolean(lanLobby.playerId && lanLobby.hostId === lanLobby.playerId)}
          graphicsQuality={graphicsQuality}
          onSelectGraphicsQuality={handleSelectGraphicsQuality}
          muted={muted}
          volume={volume}
          onChangeVolume={handleChangeVolume}
          hackerEnabled={telemetry.hackerMode.enabled}
          onSubmitCheatCode={handleSubmitCheatCode}
          onDisableHackerMode={handleDisableHackerMode}
          result={raceResult}
          onResume={handlePause}
          onRestart={handleStartSolo}
          onExitToTitle={handleExitToTitle}
        />
      )}
    </main>
  );
}
