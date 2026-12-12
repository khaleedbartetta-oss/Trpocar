import { Camera, ChevronDown, ChevronUp, Pause, ShieldAlert, Terminal, Volume2, VolumeX, Zap } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  CameraMode,
  ControlDevice,
  GamePhase,
  HackerModeState,
  HudTelemetry,
  TouchInputState,
} from '../game/types';
import { formatTimeMs } from './TitleScreen';

interface RacingHudProps {
  phase: GamePhase;
  controlDevice: ControlDevice;
  telemetry: HudTelemetry;
  minimapPath: string;
  cameraMode: CameraMode;
  muted: boolean;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onPause: () => void;
  onTouchChange: (patch: Partial<TouchInputState>) => void;
  onToggleHackerOption: (option: keyof Omit<HackerModeState, 'enabled'>) => void;
  onHackerSkipLap: () => void;
  onDisableHackerMode: () => void;
}

const RANK_LABELS = ['الأول', 'الثاني', 'الثالث', 'الرابع'];

export function RacingHud({
  phase,
  controlDevice,
  telemetry,
  minimapPath,
  cameraMode,
  muted,
  onToggleMute,
  onCycleCamera,
  onPause,
  onTouchChange,
  onToggleHackerOption,
  onHackerSkipLap,
  onDisableHackerMode,
}: RacingHudProps) {
  const rankWord = RANK_LABELS[telemetry.rank - 1] ?? `${telemetry.rank}`;
  const camLabel = cameraMode === 'chase' ? 'قريبة' : cameraMode === 'far' ? 'بعيدة' : 'أمامية';
  const isMobileMode = controlDevice === 'mobile';
  const hacker = telemetry.hackerMode;

  const [lapToast, setLapToast] = useState<{ lap: number; lastLapMs: number | null } | null>(null);
  const [hackerToast, setHackerToast] = useState<boolean>(false);
  const [hackerMenuOpen, setHackerMenuOpen] = useState<boolean>(true);
  const prevLapRef = useRef<number>(1);
  const prevHackerRef = useRef<boolean>(false);

  useEffect(() => {
    if (phase === 'countdown') {
      prevLapRef.current = 1;
      setLapToast(null);
      return;
    }
    if (phase === 'playing' && telemetry.lap > prevLapRef.current) {
      prevLapRef.current = telemetry.lap;
      setLapToast({ lap: telemetry.lap, lastLapMs: telemetry.lastLapMs });
      const t = window.setTimeout(() => setLapToast(null), 2600);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [phase, telemetry.lap, telemetry.lastLapMs]);

  useEffect(() => {
    if (hacker.enabled && !prevHackerRef.current) {
      prevHackerRef.current = true;
      setHackerMenuOpen(true);
      setHackerToast(true);
      const t = window.setTimeout(() => setHackerToast(false), 3000);
      return () => window.clearTimeout(t);
    }
    if (!hacker.enabled) {
      prevHackerRef.current = false;
      setHackerToast(false);
    }
    return undefined;
  }, [hacker.enabled]);

  const showSpeedAura = phase === 'playing' && (telemetry.isBoosting || telemetry.speedKmh >= 205 || hacker.enabled);

  return (
    <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-3 sm:p-4 md:p-6 overflow-hidden">
      {/* Speed / Nitro / Hacker Peripheral Edge Glow */}
      {showSpeedAura && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            background: hacker.enabled
              ? 'radial-gradient(circle at center, transparent 58%, rgba(16, 185, 129, 0.24) 100%)'
              : telemetry.isBoosting
                ? 'radial-gradient(circle at center, transparent 58%, rgba(6, 182, 212, 0.24) 100%)'
                : 'radial-gradient(circle at center, transparent 64%, rgba(245, 158, 11, 0.16) 100%)',
          }}
        />
      )}
      {/* Top Perimeter Area */}
      <div className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {/* Top-Right (RTL Start): Position, Lap & Timers */}
          <div className="bg-[#090e1a]/84 border border-white/12 rounded-xl px-3 py-2 sm:px-4 sm:py-3 flex items-center gap-3 sm:gap-5 shadow-lg">
            <div>
              <div className="text-[10px] sm:text-[11px] text-slate-400">المركز</div>
              <div className="text-base sm:text-xl md:text-2xl font-extrabold text-amber-400 leading-tight flex items-baseline gap-1">
                <span>{rankWord}</span>
                <span className="font-telemetry text-[11px] sm:text-xs text-slate-400">
                  /{telemetry.totalRacers}
                </span>
              </div>
            </div>

            <div className="h-7 w-px bg-white/10" />

            <div>
              <div className="text-[10px] sm:text-[11px] text-slate-400">اللفة</div>
              <div className="font-telemetry text-base sm:text-xl md:text-2xl font-bold text-white leading-tight">
                {telemetry.lap}
                <span className="text-xs sm:text-sm text-slate-400">/{telemetry.totalLaps}</span>
              </div>
            </div>

            <div className="h-7 w-px bg-white/10 hidden sm:block" />

            <div className="hidden sm:block">
              <div className="text-[11px] text-slate-400">زمن اللفة</div>
              <div className="font-telemetry text-lg md:text-xl font-bold text-cyan-300 leading-tight">
                {formatTimeMs(telemetry.currentLapMs)}
              </div>
            </div>

            {telemetry.bestLapMs !== null && (
              <>
                <div className="h-7 w-px bg-white/10 hidden md:block" />
                <div className="hidden md:block">
                  <div className="text-[11px] text-slate-400">أفضل لفة</div>
                  <div className="font-telemetry text-base font-semibold text-slate-200 leading-tight">
                    {formatTimeMs(telemetry.bestLapMs)}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Top-Left (RTL End): Quick Action Buttons + Desktop Minimap */}
          <div className="flex items-start gap-2">
            <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={onCycleCamera}
                title="تبديل الكاميرا (C)"
                className="flex items-center gap-1.5 h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl bg-[#090e1a]/84 border border-white/12 text-xs font-semibold text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4 text-cyan-400" />
                <span className="hidden sm:inline">{camLabel}</span>
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
                className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#090e1a]/84 border border-white/12 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={onPause}
                aria-label="إيقاف مؤقت"
                className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#090e1a]/84 border border-white/12 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer"
              >
                <Pause className="w-4 h-4" />
              </button>
            </div>

            {/* Compact SVG Track Minimap (visible on sm+ screens) */}
            <div className="hidden sm:block w-24 h-24 md:w-28 md:h-28 bg-[#090e1a]/84 border border-white/12 rounded-xl p-1.5 shadow-lg">
              <svg viewBox="0 0 100 100" className="w-full h-full">
                <path
                  d={minimapPath}
                  fill="none"
                  stroke="#334155"
                  strokeWidth="7"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path
                  d={minimapPath}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {telemetry.minimapDots.map((dot) => (
                  <circle
                    key={dot.id}
                    cx={dot.x}
                    cy={dot.y}
                    r={dot.isPlayer ? 4.8 : 3.3}
                    fill={dot.isPlayer ? '#fbbf24' : dot.color}
                    stroke="#090e1a"
                    strokeWidth="1.2"
                  />
                ))}
              </svg>
            </div>
          </div>
        </div>

        {/* Mobile Mode Compact Speed + Nitro Strip (placed at top so bottom corners stay 100% free for touch buttons) */}
        {isMobileMode && (
          <div className="flex items-center justify-between gap-3 bg-[#090e1a]/84 border border-white/12 rounded-xl px-3 py-2 shadow-lg">
            <div className="flex items-baseline gap-1.5">
              <span className="font-telemetry text-2xl font-bold text-white leading-none">
                {telemetry.speedKmh}
              </span>
              <span className="text-[11px] font-semibold text-slate-400">كم/س</span>
              <span className="font-telemetry text-xs font-bold text-amber-400 mr-1.5">
                G{telemetry.gear}
              </span>
            </div>

            <div className="flex-1 max-w-[160px]">
              <div className="flex items-center justify-between text-[10px] text-slate-300 mb-0.5">
                <span>{hacker.enabled && hacker.infiniteNitro ? 'توربو ∞' : 'توربو'}</span>
                <span className="font-telemetry text-cyan-300">{telemetry.nitro}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full transition-transform duration-75 origin-right"
                  style={{
                    width: '100%',
                    transform: `scaleX(${telemetry.nitro / 100})`,
                    backgroundColor: hacker.enabled
                      ? '#10b981'
                      : telemetry.isBoosting
                        ? '#fef08a'
                        : '#06b6d4',
                  }}
                />
              </div>
            </div>

            <div className="font-telemetry text-xs font-semibold text-cyan-300">
              {formatTimeMs(telemetry.currentLapMs)}
            </div>
          </div>
        )}

        {/* VIP Hacker Mode Floating Control Strip */}
        {hacker.enabled && (
          <div className="pointer-events-auto self-start bg-[#061511]/92 border border-emerald-400/50 rounded-xl shadow-[0_0_24px_rgba(16,185,129,0.28)] overflow-hidden max-w-full">
            <div className="flex items-center justify-between gap-3 px-3 py-1.5 border-b border-emerald-400/20">
              <div className="flex items-center gap-1.5 text-emerald-300 font-extrabold text-xs">
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                <span>وضع الهكر · VIP</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setHackerMenuOpen((v) => !v)}
                  className="p-1 rounded-md text-emerald-200 hover:bg-emerald-500/20 transition-colors cursor-pointer"
                  aria-label={hackerMenuOpen ? 'طي قائمة الهكر' : 'فتح قائمة الهكر'}
                >
                  {hackerMenuOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onDisableHackerMode}
                  className="px-2 py-0.5 rounded-md bg-red-500/20 hover:bg-red-500/35 border border-red-400/35 text-[10px] font-bold text-red-200 transition-colors cursor-pointer"
                >
                  إيقاف
                </button>
              </div>
            </div>

            {hackerMenuOpen && (
              <div className="p-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => onToggleHackerOption('infiniteNitro')}
                  className={`px-2 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                    hacker.infiniteNitro
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900/80 border-white/10 text-slate-400'
                  }`}
                >
                  <span className="font-telemetry opacity-75 ml-1">[1]</span>
                  توربو ∞
                </button>
                <button
                  type="button"
                  onClick={() => onToggleHackerOption('hyperSpeed')}
                  className={`px-2 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                    hacker.hyperSpeed
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900/80 border-white/10 text-slate-400'
                  }`}
                >
                  <span className="font-telemetry opacity-75 ml-1">[2]</span>
                  سرعة خارقة
                </button>
                <button
                  type="button"
                  onClick={() => onToggleHackerOption('godGrip')}
                  className={`px-2 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                    hacker.godGrip
                      ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                      : 'bg-slate-900/80 border-white/10 text-slate-400'
                  }`}
                >
                  <span className="font-telemetry opacity-75 ml-1">[3]</span>
                  ثبات واختراق
                </button>
                <button
                  type="button"
                  onClick={() => onToggleHackerOption('autoPilot')}
                  className={`px-2 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                    hacker.autoPilot
                      ? 'bg-amber-400/25 border-amber-300 text-amber-200'
                      : 'bg-slate-900/80 border-white/10 text-slate-400'
                  }`}
                >
                  <span className="font-telemetry opacity-75 ml-1">[4]</span>
                  قيادة آلية
                </button>
                {!telemetry.isLanMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => onToggleHackerOption('freezeRivals')}
                      className={`px-2 py-1 rounded-lg font-bold border transition-colors cursor-pointer ${
                        hacker.freezeRivals
                          ? 'bg-cyan-500/25 border-cyan-300 text-cyan-200'
                          : 'bg-slate-900/80 border-white/10 text-slate-400'
                      }`}
                    >
                      <span className="font-telemetry opacity-75 ml-1">[5]</span>
                      تجميد المنافسين
                    </button>
                    <button
                      type="button"
                      onClick={onHackerSkipLap}
                      className="px-2 py-1 rounded-lg font-bold border bg-amber-500/20 hover:bg-amber-500/35 border-amber-400/60 text-amber-200 transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <Zap className="w-3 h-3" />
                      <span className="font-telemetry opacity-75">[6]</span>
                      تخطي لفة
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Center Alerts: Countdown, Hacker Banner, Lap Banner, Wrong-Way, or Active Drift/Slipstream */}
      <div className="flex flex-col items-center justify-center gap-2">
        {phase === 'countdown' && (
          <div className="bg-[#090e1a]/90 border border-amber-400/40 rounded-2xl px-8 py-4 sm:px-10 sm:py-5 text-center shadow-2xl">
            <div className="text-xs text-slate-300 mb-1">استعد للانطلاق</div>
            <div className="font-telemetry text-5xl sm:text-7xl font-bold text-amber-400">
              {telemetry.countdownValue > 0 ? telemetry.countdownValue : 'انطلق!'}
            </div>
          </div>
        )}

        {hackerToast && (
          <div className="bg-[#041b15]/95 border border-emerald-400/70 rounded-2xl px-6 py-3 text-center shadow-[0_0_32px_rgba(16,185,129,0.4)]">
            <div className="flex items-center justify-center gap-2 text-emerald-300 font-extrabold text-base sm:text-xl">
              <ShieldAlert className="w-5 h-5 text-emerald-400" />
              <span>تم تفعيل وضع الهكر · VIP HACKER</span>
            </div>
            <div className="text-xs text-emerald-100/80 mt-0.5">
              توربو لا نهائي · سرعة خارقة · ثبات واختراق مفعل الآن
            </div>
          </div>
        )}

        {phase === 'playing' && telemetry.wrongWay && (
          <div className="bg-red-950/90 border border-red-500/60 rounded-xl px-5 py-2 text-center shadow-xl">
            <div className="text-sm sm:text-lg font-extrabold text-red-200">
              اتجاه خاطئ! استدر للخلف (أو اضغط R)
            </div>
          </div>
        )}

        {phase === 'playing' && !telemetry.wrongWay && lapToast && (
          <div className="bg-[#090e1a]/92 border border-amber-400/50 rounded-xl px-6 py-2.5 text-center shadow-2xl">
            <div className="text-sm sm:text-lg font-extrabold text-amber-400">
              {lapToast.lap === telemetry.totalLaps
                ? 'اللفة الأخيرة!'
                : `اللفة ${lapToast.lap} من ${telemetry.totalLaps}`}
            </div>
            {lapToast.lastLapMs !== null && (
              <div className="font-telemetry text-xs text-cyan-300 mt-0.5">
                زمن اللفة السابقة {formatTimeMs(lapToast.lastLapMs)}
              </div>
            )}
          </div>
        )}

        {phase === 'playing' && !telemetry.wrongWay && (telemetry.isDrifting || telemetry.slipstreaming) && (
          <div className="flex items-center gap-2">
            {telemetry.isDrifting && (
              <div className="bg-[#090e1a]/88 border border-amber-400/45 rounded-lg px-3 py-1 text-xs font-extrabold text-amber-300 shadow-lg">
                دريفت · شحن توربو
              </div>
            )}
            {telemetry.slipstreaming && (
              <div className="bg-[#090e1a]/88 border border-cyan-400/45 rounded-lg px-3 py-1 text-xs font-extrabold text-cyan-300 shadow-lg">
                تيار هوائي · سرعة إضافية
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Perimeter Bar */}
      {isMobileMode ? (
        /* Mobile Mode: Touch Controls ONLY, compactly sized so they ALWAYS fit inside 320px+ viewports */
        <div
          className="pointer-events-auto w-full flex items-end justify-between gap-2 pb-1 select-none touch-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          {/* Steering Group (Right Side in RTL) */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                onTouchChange({ right: true });
              }}
              onPointerUp={() => onTouchChange({ right: false })}
              onPointerCancel={() => onTouchChange({ right: false })}
              className="w-[62px] h-[62px] sm:w-16 sm:h-16 rounded-2xl bg-[#090e1a]/88 border border-white/20 text-white font-extrabold text-sm active:bg-amber-500 active:text-slate-950 touch-none shadow-lg"
            >
              يمين
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                onTouchChange({ left: true });
              }}
              onPointerUp={() => onTouchChange({ left: false })}
              onPointerCancel={() => onTouchChange({ left: false })}
              className="w-[62px] h-[62px] sm:w-16 sm:h-16 rounded-2xl bg-[#090e1a]/88 border border-white/20 text-white font-extrabold text-sm active:bg-amber-500 active:text-slate-950 touch-none shadow-lg"
            >
              يسار
            </button>
          </div>

          {/* Pedals & Boost Group (Left Side in RTL) */}
          <div className="flex flex-col items-end gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchChange({ drift: true });
                }}
                onPointerUp={() => onTouchChange({ drift: false })}
                onPointerCancel={() => onTouchChange({ drift: false })}
                className="w-[62px] h-10 sm:w-16 rounded-xl bg-slate-800/92 border border-white/20 text-white font-bold text-xs active:bg-white active:text-slate-950 touch-none shadow-lg"
              >
                دريفت
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchChange({ boost: true });
                }}
                onPointerUp={() => onTouchChange({ boost: false })}
                onPointerCancel={() => onTouchChange({ boost: false })}
                className="w-[62px] h-10 sm:w-16 rounded-xl bg-cyan-500/92 text-slate-950 font-extrabold text-xs active:bg-cyan-300 touch-none shadow-lg"
              >
                توربو
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchChange({ brake: true });
                }}
                onPointerUp={() => onTouchChange({ brake: false })}
                onPointerCancel={() => onTouchChange({ brake: false })}
                className="w-[62px] h-[62px] sm:w-16 sm:h-16 rounded-2xl bg-red-600/90 border border-red-400/30 text-white font-extrabold text-xs active:bg-red-400 touch-none shadow-lg"
              >
                فرامل
              </button>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  onTouchChange({ throttle: true });
                }}
                onPointerUp={() => onTouchChange({ throttle: false })}
                onPointerCancel={() => onTouchChange({ throttle: false })}
                className="w-[62px] h-[62px] sm:w-16 sm:h-16 rounded-2xl bg-amber-500/95 border border-amber-300/40 text-slate-950 font-extrabold text-xs active:bg-amber-300 touch-none shadow-lg"
              >
                انطلاق
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* PC Mode: Clean Speedometer + Nitro Gauge & compact keyboard reminder */
        <div className="flex items-end justify-between gap-4">
          <div
            className={`bg-[#090e1a]/84 border rounded-2xl px-5 py-3.5 min-w-[210px] shadow-lg transition-colors ${
              hacker.enabled ? 'border-emerald-400/55 shadow-[0_0_20px_rgba(16,185,129,0.2)]' : 'border-white/12'
            }`}
          >
            <div className="flex items-baseline justify-between gap-4">
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`font-telemetry text-4xl md:text-5xl font-bold leading-none ${
                    hacker.enabled ? 'text-emerald-300' : 'text-white'
                  }`}
                >
                  {telemetry.speedKmh}
                </span>
                <span className="text-xs font-semibold text-slate-400">كم/س</span>
              </div>
              <div className="font-telemetry text-sm font-bold text-amber-400">
                {hacker.enabled ? 'VIP' : `G${telemetry.gear}`}
              </div>
            </div>

            <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full transition-transform duration-75 origin-right"
                style={{
                  width: '100%',
                  transform: `scaleX(${telemetry.rpmRatio})`,
                  backgroundColor: hacker.enabled
                    ? '#10b981'
                    : telemetry.rpmRatio > 0.85
                      ? '#ef4444'
                      : '#f59e0b',
                }}
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-300 mb-1">
              <span>{hacker.enabled && hacker.infiniteNitro ? 'توربو ∞' : 'توربو'}</span>
              <span className="font-telemetry text-cyan-300">{telemetry.nitro}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full transition-transform duration-75 origin-right"
                style={{
                  width: '100%',
                  transform: `scaleX(${telemetry.nitro / 100})`,
                  backgroundColor: hacker.enabled
                    ? '#10b981'
                    : telemetry.isBoosting
                      ? '#fef08a'
                      : '#06b6d4',
                }}
              />
            </div>
          </div>

          <div className="hidden md:block bg-[#090e1a]/76 border border-white/10 rounded-xl px-3.5 py-2 text-[11px] text-slate-300">
            WASD / الأسهم للقيادة · Space توربو · Shift دريفت · C الكاميرا · R العودة للمسار
          </div>
        </div>
      )}
    </div>
  );
}
