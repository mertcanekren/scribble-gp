/** Small synthesised engine and beeps. On from the start, but browsers keep it silent until the first click or key. */
export class Sound {
  /** @author Mertcan Ekren <mertcanekren@gmail.com> */
  constructor() {
    this.on = true;
  }

  /**
   * Starts the audio if the sound is on. Must be called from a click or key press, or browsers block it.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   */
  unlock() {
    if (!this.on) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.osc = this.ctx.createOscillator();
      this.osc.type = 'sawtooth';
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.gain = this.ctx.createGain();
      this.gain.gain.value = 0;
      this.osc.connect(this.filter).connect(this.gain).connect(this.ctx.destination);
      this.osc.start();
    }
    this.ctx.resume();
  }

  /**
   * Switches the sound. Must be called from a click, or browsers block it.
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
   * Follows the speed of the car.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {number} speed Speed, 0 is idle.
   * @param {boolean} running Whether the engine is audible.
   */
  engine(speed, running) {
    if (!this.on || !this.ctx) return;
    const gear = (speed % 13) / 13, now = this.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(48 + speed * 1.5 + gear * 38, now, 0.04);
    this.filter.frequency.setTargetAtTime(260 + speed * 22, now, 0.05);
    this.gain.gain.setTargetAtTime(running ? 0.055 : 0, now, 0.08);
  }

  /**
   * Plays a short tone.
   *
   * @author Mertcan Ekren <mertcanekren@gmail.com>
   * @param {number} pitch Frequency in hertz.
   * @param {number} length Seconds.
   */
  beep(pitch, length = 0.14) {
    if (!this.on || !this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), now = this.ctx.currentTime;
    o.type = 'square';
    o.frequency.value = pitch;
    g.gain.setValueAtTime(0.05, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + length);
    o.connect(g).connect(this.ctx.destination);
    o.start();
    o.stop(now + length);
  }
}
