import { Trophy } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { GamePhase, GraphicsQuality, PlayMode, RaceResult } from '../game/types';
import { formatTimeMs } from './TitleScreen';

interface RaceModalProps {
  phase: GamePhase;
  playMode: PlayMode;
  isLanHost?: boolean;
  graphicsQuality: GraphicsQuality;
  onSelectGraphicsQuality: (quality: GraphicsQuality) => void;
  muted: boolean;
  volume: number;
  onChangeVolume: (vol: number) => void;
  hackerEnabled: boolean;
  onSubmitCheatCode: (code: string) => boolean;
  onDisableHackerMode: () => void;
  result: RaceResult | null;
  onResume: () => void;
  onRestart: () => void;
  onExitToTitle: () => void;
}

const RANK_TITLES = ['المركز الأول!', 'المركز الثاني!', 'المركز الثالث', 'المركز الرابع'];

export function RaceModal({
  phase,
  playMode,
  isLanHost = false,
  graphicsQuality,
  onSelectGraphicsQuality,
  muted,
  volume,
  onChangeVolume,
  hackerEnabled,
  onSubmitCheatCode,
  onDisableHackerMode,
  result,
  onResume,
  onRestart,
  onExitToTitle,
}: RaceModalProps) {
  const [codeValue, setCodeValue] = useState('');
  const [codeFeedback, setCodeFeedback] = useState<'none' | 'ok' | 'invalid'>('none');

  if (phase !== 'paused' && phase !== 'finished') {
    return null;
  }

  const isLan = playMode === 'lan';

  const handleCodeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!codeValue.trim()) return;
    const ok = onSubmitCheatCode(codeValue);
    if (ok) {
      setCodeFeedback('ok');
      setCodeValue('');
    } else {
      setCodeFeedback('invalid');
    }
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-black/60">
      <div className="w-full max-w-md bg-[#0b101b]/95 border border-white/15 rounded-2xl p-6 md:p-7 shadow-2xl text-center">
        {phase === 'paused' ? (
          <>
            <h2 className="text-2xl font-extrabold text-white">إعدادات السباق والإيقاف</h2>
            <p className="text-sm text-slate-300 mt-1.5">
              {isLan
                ? 'سباق LAN مستمر في الخلفية؛ يمكنك تعديل الجرافيكس والصوت أو المتابعة فوراً.'
                : 'يمكنك ضبط الجرافيكس ومستوى الصوت أو متابعة السباق.'}
            </p>

            {/* Graphics & Audio Quick Settings */}
            <div className="mt-5 bg-slate-900/90 border border-white/10 rounded-xl p-3.5 text-right space-y-3">
              <div>
                <div className="text-xs font-bold text-slate-300 mb-1.5">جودة الجرافيكس</div>
                <div className="grid grid-cols-3 gap-1.5">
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
                        className={`py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                          active
                            ? 'bg-emerald-400 text-slate-950 border-emerald-300'
                            : 'bg-slate-800 text-slate-200 border-white/10 hover:border-white/25'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1 border-t border-white/10">
                <span className="text-xs font-bold text-slate-300 whitespace-nowrap">
                  مستوى الصوت
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={muted ? 0 : Math.round(volume * 100)}
                  onChange={(e) => onChangeVolume(Number(e.target.value) / 100)}
                  aria-label="مستوى الصوت"
                  className="flex-1 accent-amber-400 cursor-pointer"
                />
                <span className="font-telemetry text-xs font-bold text-amber-400 w-9 text-left">
                  {muted ? 0 : Math.round(volume * 100)}%
                </span>
              </div>

              <div className="pt-2 border-t border-white/10">
                {hackerEnabled ? (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-300">
                      وضع الهكر (VIP) مفعل
                    </span>
                    <button
                      type="button"
                      onClick={onDisableHackerMode}
                      className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 text-xs font-bold text-red-200 transition-colors cursor-pointer"
                    >
                      إيقاف الهكر
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleCodeSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={codeValue}
                      onChange={(e) => {
                        setCodeValue(e.target.value);
                        if (codeFeedback !== 'none') setCodeFeedback('none');
                      }}
                      placeholder="كود سري..."
                      dir="ltr"
                      className="flex-1 bg-slate-950/80 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
                    >
                      تفعيل
                    </button>
                  </form>
                )}
                {codeFeedback === 'invalid' && !hackerEnabled && (
                  <div className="text-[11px] text-red-400 mt-1">الكود غير صحيح</div>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-base transition-colors cursor-pointer"
              >
                متابعة السباق
              </button>
              {!isLan && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-white/10 transition-colors cursor-pointer"
                >
                  إعادة السباق
                </button>
              )}
              <button
                type="button"
                onClick={onExitToTitle}
                className="w-full py-3 rounded-xl bg-transparent hover:bg-white/5 text-slate-300 font-semibold text-sm border border-white/10 transition-colors cursor-pointer"
              >
                {isLan ? 'مغادرة الغرفة والعودة للرئيسية' : 'العودة لاختيار السيارة'}
              </button>
            </div>
          </>
        ) : (
          result && (
            <>
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-400/30 mb-3">
                <Trophy className="w-7 h-7 text-amber-400" />
              </div>

              <h2 className="text-3xl font-extrabold text-white">
                {RANK_TITLES[result.rank - 1] ?? `المركز ${result.rank}`}
              </h2>
              <p className="text-sm text-slate-300 mt-1">
                أنهيت السباق من بين {result.totalRacers} متسابقين
              </p>

              <div className="mt-5 grid grid-cols-2 gap-3 text-right">
                <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5">
                  <div className="text-xs text-slate-400">الزمن الكلي</div>
                  <div className="font-telemetry text-xl font-bold text-white mt-0.5">
                    {formatTimeMs(result.totalTimeMs)}
                  </div>
                </div>
                <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5">
                  <div className="text-xs text-slate-400">أفضل لفة</div>
                  <div className="font-telemetry text-xl font-bold text-cyan-300 mt-0.5">
                    {result.bestLapMs ? formatTimeMs(result.bestLapMs) : '--:--.--'}
                  </div>
                </div>
              </div>

              {result.isNewRecord && (
                <p className="mt-3 text-xs font-bold text-amber-400">
                  تم تسجيل رقم قياسي شخصي جديد لأسرع لفة
                </p>
              )}

              <div className="mt-6 flex flex-col gap-2.5">
                {!isLan && (
                  <button
                    type="button"
                    onClick={onRestart}
                    className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-base transition-colors cursor-pointer"
                  >
                    سباق جديد
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExitToTitle}
                  className="w-full py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm border border-white/10 transition-colors cursor-pointer"
                >
                  {isLan
                    ? isLanHost
                      ? 'العودة لغرفة LAN لسباق جديد'
                      : 'العودة لغرفة الانتظار'
                    : 'تغيير السيارة'}
                </button>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
}
