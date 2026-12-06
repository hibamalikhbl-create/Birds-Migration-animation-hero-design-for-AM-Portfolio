/**
 * Looping brown-noise wind synth:
 * - Lowpass filter at 600 Hz
 * - Modulated ±260 Hz by a 0.07 Hz sine LFO
 * - Gain smoothly ramped to 0.5 over 0.8 s
 */
export class WindAudio {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private lfo: OscillatorNode | null = null;
  private active = false;

  public isPlaying(): boolean {
    return this.active;
  }

  private ensureInit(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const sampleRate = ctx.sampleRate;
    const duration = 6;
    const length = sampleRate * duration;
    const buffer = ctx.createBuffer(2, length, sampleRate);

    // Generate seamless brown noise per channel
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 3.2;
      }
      // Crossfade edges for seamless looping
      const fadeSamples = Math.floor(sampleRate * 0.15);
      for (let i = 0; i < fadeSamples; i++) {
        const t = i / fadeSamples;
        const endIdx = length - fadeSamples + i;
        data[endIdx] = data[endIdx] * (1 - t) + data[i] * t;
      }
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    filter.Q.value = 0.7;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 260;

    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    source.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);

    source.start(0);
    lfo.start(0);

    this.ctx = ctx;
    this.gain = masterGain;
    this.source = source;
    this.lfo = lfo;
    return ctx;
  }

  public enable(): boolean {
    const ctx = this.ensureInit();
    if (!ctx || !this.gain) return false;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(0.5, now + 0.8);
    this.active = true;
    return true;
  }

  public disable(): boolean {
    if (!this.ctx || !this.gain) {
      this.active = false;
      return false;
    }
    const now = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(now);
    this.gain.gain.setValueAtTime(this.gain.gain.value, now);
    this.gain.gain.linearRampToValueAtTime(0.0, now + 0.5);
    this.active = false;
    return false;
  }

  public toggle(): boolean {
    return this.active ? this.disable() : this.enable();
  }

  public dispose(): void {
    try {
      this.source?.stop();
      this.lfo?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore audio teardown errors
    }
    this.ctx = null;
    this.gain = null;
    this.source = null;
    this.lfo = null;
    this.active = false;
  }
}
