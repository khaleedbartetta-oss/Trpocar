import {
  Check,
  Copy,
  KeyRound,
  Link2,
  LogOut,
  Monitor,
  PlusCircle,
  Server,
  Sliders,
  Smartphone,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  CAR_SPECS,
  CarSpec,
  ControlDevice,
  GraphicsQuality,
  LanLobbyState,
  PlayMode,
} from '../game/types';

interface TitleScreenProps {
  selectedCar: CarSpec;
  onSelectCar: (spec: CarSpec) => void;
  controlDevice: ControlDevice;
  onSelectControlDevice: (device: ControlDevice) => void;
  graphicsQuality: GraphicsQuality;
  onSelectGraphicsQuality: (quality: GraphicsQuality) => void;
  playMode: PlayMode;
  onSelectPlayMode: (mode: PlayMode) => void;
  lanLobby: LanLobbyState;
  onCreateLanRoom: () => void;
  onJoinLanRoom: (code: string) => void;
  onStartLanRace: () => void;
  onLeaveLanRoom: () => void;
  onStartSolo: () => void;
  bestLapMs: number | null;
  muted: boolean;
  volume: number;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
}

export function formatTimeMs(ms: number): string {
  const totalSeconds = Math.max(0, ms / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export function TitleScreen({
  selectedCar,
  onSelectCar,
  controlDevice,
  onSelectControlDevice,
  graphicsQuality,
  onSelectGraphicsQuality,
  playMode,
  onSelectPlayMode,
  lanLobby,
  onCreateLanRoom,
  onJoinLanRoom,
  onStartLanRace,
  onLeaveLanRoom,
  onStartSolo,
  bestLapMs,
  muted,
  volume,
  onChangeVolume,
  onToggleMute,
}: TitleScreenProps) {
  const [lanActionTab, setLanActionTab] = useState<'create' | 'join'>('create');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = Boolean(lanLobby.playerId && lanLobby.hostId === lanLobby.playerId);
  const inRoom = Boolean(lanLobby.code);
  const canHostStart = lanLobby.players.length >= 2;

  const handleCopyCode = () => {
    if (!lanLobby.code) return;
    void navigator.clipboard?.writeText(lanLobby.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="absolute inset-0 z-20 pointer-events-none flex flex-col justify-between p-3 sm:p-6 md:p-8 overflow-y-auto">
      {/* Top Bar: Bespoke SVG Emblem Lockup & Mute Button */}
      <div className="flex items-start justify-between gap-3">
        <div className="pointer-events-auto max-w-md bg-[#090e1a]/86 border border-white/12 rounded-xl px-3.5 py-2.5 sm:px-5 sm:py-3.5 shadow-2xl">
          <div className="flex items-center gap-3">
            <svg
              width="36"
              height="36"
              viewBox="0 0 48 48"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0 sm:w-10 sm:h-10"
            >
              <path
                d="M6 34L14 14H42L34 34H6Z"
                fill="#0f172a"
                stroke="#f59e0b"
                strokeWidth="2.5"
              />
              <path d="M16 24H33" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
              <path d="M12 29H27" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M19 19H36" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <div>
              <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight text-white leading-tight">
                سباق التوربو <span className="font-telemetry text-amber-400">3D</span>
              </h1>
              <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>حلبة الوادي السريع</span>
                <span aria-hidden="true">·</span>
                <span>3 لفات</span>
                {bestLapMs !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-telemetry text-cyan-300">
                      أفضل لفة {formatTimeMs(bestLapMs)}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
          className="pointer-events-auto flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#090e1a]/86 border border-white/12 text-slate-200 hover:text-white hover:border-white/30 transition-colors cursor-pointer shrink-0"
        >
          {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
        </button>
      </div>

      {/* Bottom Dock: Mode + Device + Car + LAN Lobby */}
      <div className="flex flex-col items-center gap-2 w-full mt-auto pt-4">
        <div className="pointer-events-auto w-full max-w-3xl bg-[#090e1a]/92 border border-white/14 rounded-2xl p-3.5 sm:p-5 shadow-2xl">
          {/* Row 1: Play Mode (Solo vs LAN) & Control Device (PC vs Mobile) */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pb-3 mb-3 border-b border-white/10">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <span className="text-xs font-bold text-slate-300 whitespace-nowrap">الوضع:</span>
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => onSelectPlayMode('solo')}
                  className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer border ${
                    playMode === 'solo'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-900/80 text-slate-200 border-white/12 hover:border-white/30'
                  }`}
                >
                  لعب فردي
                </button>
                <button
                  type="button"
                  onClick={() => onSelectPlayMode('lan')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer border ${
                    playMode === 'lan'
                      ? 'bg-amber-500 text-slate-950 border-amber-400'
                      : 'bg-slate-900/80 text-slate-200 border-white/12 hover:border-white/30'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>وضع LAN</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-start gap-2">
              <span className="text-xs font-bold text-slate-300 whitespace-nowrap">الجهاز:</span>
              <div className="grid grid-cols-2 sm:flex items-center gap-1.5 flex-1 sm:flex-none">
                <button
                  type="button"
                  onClick={() => onSelectControlDevice('pc')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer border ${
                    controlDevice === 'pc'
                      ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                      : 'bg-slate-900/80 text-slate-200 border-white/12 hover:border-white/30'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5 shrink-0" />
                  <span>كمبيوتر</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectControlDevice('mobile')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer border ${
                    controlDevice === 'mobile'
                      ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                      : 'bg-slate-900/80 text-slate-200 border-white/12 hover:border-white/30'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>تليفون</span>
                </button>
              </div>
            </div>
          </div>

          {/* Row 1.5: Graphics Quality & Master Audio Level */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 mb-3 border-b border-white/10">
            <div className="flex items-center justify-between sm:justify-start gap-2">
              <span className="flex items-center gap-1 text-xs font-bold text-slate-300 whitespace-nowrap">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                <span>الجرافيكس:</span>
              </span>
              <div className="grid grid-cols-3 sm:flex items-center gap-1.5 flex-1 sm:flex-none">
                {(
                  [
                    { id: 'high', label: 'عالي' },
                    { id: 'medium', label: 'متوسط' },
                    { id: 'low', label: 'منخفض' },
                  ] as const
                ).map((preset) => {
                  const active = graphicsQuality === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectGraphicsQuality(preset.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer border ${
                        active
                          ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                          : 'bg-slate-900/80 text-slate-200 border-white/12 hover:border-white/30'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2.5">
              <span className="text-xs font-bold text-slate-300 whitespace-nowrap">الصوت:</span>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={muted ? 0 : Math.round(volume * 100)}
                onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                aria-label="مستوى الصوت"
                className="w-28 sm:w-32 accent-amber-400 cursor-pointer"
              />
              <span className="font-telemetry text-xs font-bold text-amber-400 w-9 text-left">
                {muted ? 0 : Math.round(volume * 100)}%
              </span>
            </div>
          </div>

          {/* Row 2: Car Selector */}
          <div className="mb-3">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1.5">
              {CAR_SPECS.map((car) => {
                const active = car.id === selectedCar.id;
                return (
                  <button
                    key={car.id}
                    type="button"
                    onClick={() => onSelectCar(car)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                      active
                        ? 'bg-white text-slate-950 border-white'
                        : 'bg-slate-900/80 text-slate-200 border-white/10 hover:border-white/30'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: car.cssColor }}
                    />
                    <span>{car.nameAr}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] sm:text-xs text-slate-300">
              <span className="font-semibold text-white">{selectedCar.taglineAr}</span>
              <span aria-hidden="true">·</span>
              <span className="font-telemetry">السرعة {selectedCar.topSpeedKmh} كم/س</span>
              <span aria-hidden="true">·</span>
              <span className="font-telemetry">التحكم {selectedCar.stats.handling}%</span>
            </div>
          </div>

          {/* Row 3: Solo Start OR LAN Room Code Flow */}
          {playMode === 'solo' ? (
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={onStartSolo}
                className="w-full md:w-auto px-8 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 font-extrabold text-sm sm:text-base transition-all whitespace-nowrap cursor-pointer shadow-lg shadow-amber-500/20"
              >
                ابدأ السباق
              </button>
            </div>
          ) : !inRoom ? (
            /* LAN Entry: Server Sync + Make Code OR Enter Code */
            <div className="pt-2 border-t border-white/10">


              <div className="grid grid-cols-2 gap-2 mb-3">
                <button
                  type="button"
                  onClick={() => setLanActionTab('create')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer border ${
                    lanActionTab === 'create'
                      ? 'bg-slate-800 text-white border-amber-400/70'
                      : 'bg-slate-900/60 text-slate-300 border-white/10 hover:border-white/25'
                  }`}
                >
                  <PlusCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>إنشاء كود (Make Code)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLanActionTab('join')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-colors cursor-pointer border ${
                    lanActionTab === 'join'
                      ? 'bg-slate-800 text-white border-cyan-400/70'
                      : 'bg-slate-900/60 text-slate-300 border-white/10 hover:border-white/25'
                  }`}
                >
                  <KeyRound className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>دخول بكود (Enter Code)</span>
                </button>
              </div>

              {lanActionTab === 'create' ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-300">
                    أنشئ غرفة سباق واحصل على كود ترسله للاعب الثاني على نفس الراوتر أو الشبكة.
                  </p>
                  <button
                    type="button"
                    onClick={onCreateLanRoom}
                    className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    إنشاء كود الغرفة
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    onJoinLanRoom(joinCodeInput);
                  }}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={joinCodeInput}
                    onChange={(e) => setJoinCodeInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="أدخل الكود (مثال: 4829)"
                    className="flex-1 bg-slate-900 border border-white/15 rounded-xl px-4 py-2.5 text-center font-telemetry text-lg font-bold tracking-widest text-white placeholder:text-slate-500 placeholder:font-sans placeholder:text-xs placeholder:tracking-normal focus:outline-none focus:border-cyan-400"
                  />
                  <button
                    type="submit"
                    className="px-6 py-2.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-extrabold text-sm transition-colors whitespace-nowrap cursor-pointer"
                  >
                    دخول السباق
                  </button>
                </form>
              )}

              {lanLobby.error && (
                <p className="mt-2 text-xs font-bold text-red-400 text-center">
                  {lanLobby.error}
                </p>
              )}
            </div>
          ) : (
            /* Inside LAN Lobby Waiting Room */
            <div className="pt-2.5 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs text-slate-300">كود الغرفة:</span>
                  {lanLobby.code && (
                    <span className="font-telemetry text-2xl font-extrabold tracking-widest text-amber-400 bg-slate-900 border border-amber-400/40 rounded-lg px-3 py-0.5">
                      {lanLobby.code}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer border border-white/10"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>تم النسخ</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>نسخ</span>
                      </>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onLeaveLanRoom}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-red-950/60 text-xs font-semibold text-slate-300 hover:text-red-200 border border-white/10 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>مغادرة</span>
                </button>
              </div>

              {/* Players List */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-3">
                {lanLobby.players.map((pl) => {
                  const car = CAR_SPECS.find((c) => c.id === pl.carId) || CAR_SPECS[0];
                  const isMe = pl.id === lanLobby.playerId;
                  return (
                    <div
                      key={pl.id}
                      className="flex items-center justify-between gap-2 bg-slate-900/90 border border-white/10 rounded-lg px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: car.cssColor }}
                        />
                        <span className="font-bold text-white">
                          {pl.label} {isMe ? '(أنت)' : ''}
                        </span>
                      </div>
                      <span className="text-slate-400">
                        {car.nameAr} {pl.isHost ? '· المضيف' : ''}
                      </span>
                    </div>
                  );
                })}
                {lanLobby.players.length < 2 && (
                  <div className="flex items-center justify-center bg-slate-900/50 border border-dashed border-white/15 rounded-lg px-3 py-2 text-xs text-slate-400">
                    في انتظار دخول اللاعب الثاني بالكود...
                  </div>
                )}
              </div>

              {lanLobby.error && (
                <p className="mb-2 text-xs font-bold text-red-400 text-center">
                  {lanLobby.error}
                </p>
              )}

              {isHost ? (
                <button
                  type="button"
                  onClick={onStartLanRace}
                  disabled={!canHostStart}
                  className={`w-full py-3 rounded-xl font-extrabold text-sm sm:text-base transition-all ${
                    canHostStart
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer shadow-lg shadow-amber-500/20'
                      : 'bg-slate-800 text-slate-400 cursor-not-allowed border border-white/10'
                  }`}
                >
                  {canHostStart
                    ? `ابدأ سباق LAN (${lanLobby.players.length} لاعبين)`
                    : 'أرسل الكود لصديقك ليضغط (دخول بكود) ثم ابدأ السباق'}
                </button>
              ) : (
                <div className="w-full py-2.5 rounded-xl bg-slate-900 border border-cyan-400/30 text-cyan-300 font-bold text-xs sm:text-sm text-center">
                  تم الانضمام للغرفة — في انتظار المضيف لبدء السباق...
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Control Instructions based on selected device */}
        <div className="pointer-events-auto w-full max-w-3xl bg-[#090e1a]/82 border border-white/10 rounded-xl px-3.5 py-2 text-center text-[11px] sm:text-xs text-slate-200 leading-relaxed">
          {controlDevice === 'pc' ? (
            <span>
              <strong className="text-amber-400">طريقة اللعب على الكمبيوتر:</strong>{' '}
              W أو ↑ للانطلاق · S أو ↓ للفرامل والرجوع · A / D أو الأسهم للتوجيه · Space للتوربو · Shift للدريفت · C لتبديل الكاميرا · R للعودة للمسار
            </span>
          ) : (
            <span>
              <strong className="text-cyan-300">طريقة اللعب على التليفون:</strong>{' '}
              أزرار اللمس داخل الشاشة — يمين ويسار للتوجيه على اليمين، وانطلاق وفرامل وتوربو ودريفت على اليسار
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
