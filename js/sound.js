/** Synthesised engine, tire skid, gravel rumble, countdown and finish tones. Silent until first user gesture. */
const GEARS = [0, 14, 26, 37, 50];

export class Sound {
  /** @author Mertcan Ekren <mertcanekren@gmail.com> */
  constructor() {
    this.on = true;
  }

  /**
   * Starts the audio graph if sound is enabled. Must be called from a click or key press.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   */
  unlock() {
    if (!this.on) return;
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;

      this.master = ctx.createGain();
      this.master.gain.value = 0.85;
      this.compressor = ctx.createDynamicsCompressor();
      this.master.connect(this.compressor).connect(ctx.destination);

      // Dual-oscillator engine (main sawtooth + warm triangle sub octave)
      this.osc = ctx.createOscillator();
      this.osc.type = 'sawtooth';
      this.sub = ctx.createOscillator();
      this.sub.type = 'triangle';
      this.subGain = ctx.createGain();
      this.subGain.gain.value = 0.45;
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.Q.value = 2.5;
      this.gain = ctx.createGain();
      this.gain.gain.value = 0;

      this.osc.connect(this.filter);
      this.sub.connect(this.subGain).connect(this.filter);
      this.filter.connect(this.gain).connect(this.master);
      this.osc.start();
      this.sub.start();

      // Shared 1-second looping white noise buffer for tire skid and off-road gravel
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

      this.skidSrc = ctx.createBufferSource();
      this.skidSrc.buffer = buf;
      this.skidSrc.loop = true;
      this.skidFilter = ctx.createBiquadFilter();
      this.skidFilter.type = 'bandpass';
      this.skidFilter.frequency.value = 1650;
      this.skidFilter.Q.value = 4.5;
      this.skidGain = ctx.createGain();
      this.skidGain.gain.value = 0;
      this.skidSrc.connect(this.skidFilter).connect(this.skidGain).connect(this.master);
      this.skidSrc.start();

      this.rumbleSrc = ctx.createBufferSource();
      this.rumbleSrc.buffer = buf;
      this.rumbleSrc.loop = true;
      this.rumbleFilter = ctx.createBiquadFilter();
      this.rumbleFilter.type = 'bandpass';
      this.rumbleFilter.frequency.value = 240;
      this.rumbleFilter.Q.value = 1.4;
      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0;
      this.rumbleSrc.connect(this.rumbleFilter).connect(this.rumbleGain).connect(this.master);
      this.rumbleSrc.start();
    }
    this.ctx.resume();
  }

  /**
   * Switches the sound on or off. Must be called from a click.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @returns {boolean} New state.
   */
  toggle() {
    this.on = !this.on;
    if (this.on) this.unlock(); else this.ctx?.suspend();
    return this.on;
  }

  /**
   * Updates engine pitch, filter cutoff, tire skid and gravel rumble from car telemetry.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {number} speed Forward speed, 0 is idle.
   * @param {boolean} running Whether vehicle audio should be audible.
   * @param {{slip?: number, off?: boolean, surface?: string, boost?: boolean}} [extra] Lateral slip, off-road, surface and boost state.
   */
  engine(speed, running, extra = {}) {
    if (!this.on || !this.ctx) return;
    const now = this.ctx.currentTime;
    const s = Math.max(0, speed);
    const boost = Boolean(extra.boost);
    const exitBoost = Boolean(extra.exitBoost);
    const surface = extra.surface || 'asphalt';
    let gear = 0;
    while (gear < 3 && s >= GEARS[gear + 1]) gear++;
    const lo = GEARS[gear];
    const hi = GEARS[gear + 1];
    const rpm = Math.min(1, Math.max(0, (s - lo) / (hi - lo)));
    const freq = 60 + gear * 16 + rpm * 105 + (boost ? 18 : exitBoost ? 10 : 0);

    this.osc.frequency.setTargetAtTime(freq, now, 0.04);
    this.sub.frequency.setTargetAtTime(freq * 0.5, now, 0.04);
    this.filter.frequency.setTargetAtTime(240 + s * 28 + rpm * 420 + (boost ? 350 : exitBoost ? 200 : 0), now, 0.05);
    this.gain.gain.setTargetAtTime(running ? (s < 1 ? 0.04 : 0.068) : 0, now, 0.08);

    const slip = Math.abs(extra.slip || 0);
    const off = Boolean(extra.off);
    this.skidFilter.frequency.setTargetAtTime(surface === 'ice' ? 2300 : 1650, now, 0.06);
    const skidTarget = running && !off && s > 8 && slip > 3.5
      ? Math.min(1, (slip - 3.5) / 8) * (surface === 'ice' ? 0.042 : 0.055)
      : 0;
    const dirtOnRoad = running && !off && surface === 'dirt' && s > 4 ? Math.min(1, s / 35) * 0.032 : 0;
    const rumbleTarget = running && off && s > 3
      ? Math.min(1, s / 20) * 0.08
      : dirtOnRoad;

    this.skidGain.gain.setTargetAtTime(skidTarget, now, 0.04);
    this.rumbleGain.gain.setTargetAtTime(rumbleTarget, now, 0.05);
  }

  /**
   * Plays a crisp sector split chime.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {'purple'|'green'|'yellow'} color Sector status.
   */
  sector(color) {
    if (!this.on || !this.ctx) return;
    const pitch = color === 'purple' ? 1046.5 : color === 'green' ? 784 : 494;
    this.tone(pitch, 'triangle', 0.14, 0.055, 0);
  }

  /**
   * Plays a countdown beep or the GO fifth chord.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {boolean} [go] True on race start.
   */
  countdown(go = false) {
    if (!this.on || !this.ctx) return;
    if (go) {
      this.tone(880, 'triangle', 0.28, 0.08, 0);
      this.tone(1318.5, 'sine', 0.34, 0.06, 0);
    } else {
      this.tone(440, 'triangle', 0.16, 0.08, 0);
    }
  }

  /**
   * Plays a lap completion or new record fanfare.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {boolean} [won] Whether the player beat the ghost or set a first lap.
   * @param {boolean} [isRecord] True when claiming a #1 server track record.
   */
  finish(won = true, isRecord = false) {
    if (!this.on || !this.ctx) return;
    if (isRecord) {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 'triangle', 0.22, 0.075, i * 0.075));
    } else if (won) {
      [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, 'triangle', 0.2, 0.065, i * 0.08));
    } else {
      [392, 329.63].forEach((f, i) => this.tone(f, 'sine', 0.22, 0.06, i * 0.11));
    }
  }

  /**
   * Plays a single shaped tone into the master bus.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {number} pitch Frequency in hertz.
   * @param {OscillatorType} type Waveform.
   * @param {number} length Duration in seconds.
   * @param {number} peak Peak gain.
   * @param {number} delay Delay in seconds.
   */
  tone(pitch, type, length, peak, delay = 0) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const start = ctx.currentTime + delay;
    o.type = type;
    o.frequency.value = pitch;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(peak, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + length);
    o.connect(g).connect(this.master || ctx.destination);
    o.start(start);
    o.stop(start + length + 0.02);
  }

  /**
   * Plays a short tone (kept for compatibility).
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {number} pitch Frequency in hertz.
   * @param {number} [length] Seconds.
   */
  beep(pitch, length = 0.14) {
    if (!this.on || !this.ctx) return;
    this.tone(pitch, 'triangle', length, 0.06, 0);
  }
}
