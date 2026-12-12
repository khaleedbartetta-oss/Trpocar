const VOLUME_STORAGE_KEY = 'turbo_asphalt_volume';

export class RaceAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineHarmOsc: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private noiseGain: GainNode | null = null;
  private noiseFilter: BiquadFilterNode | null = null;

  private muted = false;
  private volume = 1.0; // Default to max volume (100%)
  private unlocked = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(VOLUME_STORAGE_KEY);
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          this.volume = parsed;
        }
      }
    }
  }

  private getTargetMasterGain(): number {
    if (this.muted) return 0;
    return 0.92 * this.volume;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(vol: number): void {
    const clamped = Math.min(1, Math.max(0, vol));
    this.volume = clamped;
    if (clamped > 0 && this.muted) {
      this.muted = false;
    }
    if (typeof window !== 'undefined') {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(clamped));
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getTargetMasterGain(), this.ctx.currentTime, 0.04);
    }
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getTargetMasterGain(), this.ctx.currentTime, 0.04);
    }
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    // Limiter/Compressor keeps max volume rich and loud on PC speakers without clipping
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
    this.compressor.knee.setValueAtTime(16, this.ctx.currentTime);
    this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
    this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
    this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);
    this.compressor.connect(this.ctx.destination);

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.getTargetMasterGain();
    this.masterGain.connect(this.compressor);

    // Rich 3-layer Engine Synth (Sawtooth + Sub Triangle + 1.5x Harmonic Growl)
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 380;
    this.engineFilter.Q.value = 2.8;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 55;

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 27.5;

    this.engineHarmOsc = this.ctx.createOscillator();
    this.engineHarmOsc.type = 'sawtooth';
    this.engineHarmOsc.frequency.value = 82.5;
    const harmGain = this.ctx.createGain();
    harmGain.gain.value = 0.35;

    this.engineOsc.connect(this.engineFilter);
    this.engineSubOsc.connect(this.engineFilter);
    this.engineHarmOsc.connect(harmGain);
    harmGain.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc.start();
    this.engineSubOsc.start();
    this.engineHarmOsc.start();

    // Filtered Noise Generator for Tire Screech / Drift / Turbo Wind Rush
    const bufSize = this.ctx.sampleRate * 1.5;
    const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    this.noiseFilter = this.ctx.createBiquadFilter();
    this.noiseFilter.type = 'bandpass';
    this.noiseFilter.frequency.value = 1200;
    this.noiseFilter.Q.value = 4.0;

    this.noiseGain = this.ctx.createGain();
    this.noiseGain.gain.value = 0.0;

    noiseSrc.connect(this.noiseFilter);
    this.noiseFilter.connect(this.noiseGain);
    this.noiseGain.connect(this.masterGain);
    noiseSrc.start();

    this.unlocked = true;
  }

  public updateDriving(opts: {
    active: boolean;
    speedRatio: number;
    rpmRatio: number;
    drifting: boolean;
    boosting: boolean;
  }): void {
    if (
      !this.ctx ||
      !this.engineOsc ||
      !this.engineSubOsc ||
      !this.engineHarmOsc ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.noiseGain ||
      !this.noiseFilter
    ) {
      return;
    }
    const now = this.ctx.currentTime;
    if (!opts.active) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      this.noiseGain.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const baseFreq = 50 + opts.rpmRatio * 145 + (opts.boosting ? 38 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.035);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);
    this.engineHarmOsc.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.035);
    this.engineFilter.frequency.setTargetAtTime(
      320 + opts.rpmRatio * 1550 + (opts.boosting ? 750 : 0),
      now,
      0.045,
    );
    this.engineGain.gain.setTargetAtTime(0.22 + opts.speedRatio * 0.2, now, 0.05);

    // Tire screech / turbo air rush
    if (opts.drifting && opts.speedRatio > 0.25) {
      this.noiseFilter.frequency.setTargetAtTime(1480, now, 0.04);
      this.noiseFilter.Q.setTargetAtTime(5.2, now, 0.04);
      this.noiseGain.gain.setTargetAtTime(0.22, now, 0.04);
    } else if (opts.boosting) {
      this.noiseFilter.frequency.setTargetAtTime(680, now, 0.04);
      this.noiseFilter.Q.setTargetAtTime(1.1, now, 0.04);
      this.noiseGain.gain.setTargetAtTime(0.26, now, 0.04);
    } else {
      this.noiseGain.gain.setTargetAtTime(0, now, 0.06);
    }
  }

  public playCountdownTone(isGo: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isGo ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isGo ? 880 : 440, now);
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.48 : 0.24));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + (isGo ? 0.5 : 0.25));
  }

  public playCollision(intensity: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.18);
    const vol = Math.min(0.62, 0.22 + intensity * 0.4);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playBoostPad(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(1240, now + 0.24);
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public playLapFanfare(isFinish: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = isFinish ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 783.99];
    const now = this.ctx.currentTime;
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.1;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.35, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public playHackerToggle(enabled: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = enabled ? [440, 659.25, 880, 1318.5] : [659.25, 440, 293.66];
    const now = this.ctx.currentTime;
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = enabled ? 'square' : 'triangle';
      const t = now + idx * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
