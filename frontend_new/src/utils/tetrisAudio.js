// frontend_new/src/utils/tetrisAudio.js
// Procedural Cyber Neon Arcade Synthesizer via Web Audio API (Zero external audio files required)

class TetrisAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastSoftDropAt = 0;
    try {
      const saved = localStorage.getItem('tetris_muted');
      if (saved === '1') this.muted = true;
    } catch {
      // Ignore storage access errors
    }
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem('tetris_muted', this.muted ? '1' : '0');
    } catch {
      // Ignore storage access errors
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  isMuted() {
    return this.muted;
  }

  _tone({ type = 'sine', freq = 440, endFreq = null, duration = 0.08, gain = 0.14, delay = 0 }) {
    const ctx = this._ensureCtx();
    if (!ctx) return;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + Math.min(0.008, duration * 0.25));
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(ctx.destination);

    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  playMove() {
    this._tone({ type: 'triangle', freq: 195, endFreq: 145, duration: 0.028, gain: 0.09 });
  }

  playSoftDrop() {
    const now = performance.now();
    if (now - this.lastSoftDropAt < 45) return;
    this.lastSoftDropAt = now;
    this._tone({ type: 'sine', freq: 240, endFreq: 190, duration: 0.022, gain: 0.06 });
  }

  playRotate(isTSpinSlot = false) {
    if (isTSpinSlot) {
      this._tone({ type: 'sawtooth', freq: 520, endFreq: 1040, duration: 0.075, gain: 0.14 });
      this._tone({ type: 'triangle', freq: 780, endFreq: 1320, duration: 0.08, gain: 0.11, delay: 0.02 });
    } else {
      this._tone({ type: 'triangle', freq: 520, endFreq: 760, duration: 0.042, gain: 0.11 });
    }
  }

  playHold() {
    this._tone({ type: 'sine', freq: 330, endFreq: 495, duration: 0.065, gain: 0.11 });
  }

  playLock() {
    this._tone({ type: 'triangle', freq: 150, endFreq: 85, duration: 0.048, gain: 0.11 });
  }

  playHardDrop() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    // Sub-bass punch thud
    this._tone({ type: 'sine', freq: 165, endFreq: 38, duration: 0.11, gain: 0.26 });
    this._tone({ type: 'triangle', freq: 110, endFreq: 34, duration: 0.085, gain: 0.18 });

    // Short filtered noise impact transient
    const bufferSize = Math.floor(ctx.sampleRate * 0.05);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(520, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
  }

  playClear({ lines = 1, combo = 0, isTSpin = false, isB2B = false, isPerfectClear = false } = {}) {
    // Semitone ascension per combo count
    const semitoneFactor = Math.pow(2, Math.min(14, Math.max(0, combo)) / 12);
    const base = 440 * semitoneFactor;

    if (isPerfectClear) {
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((n, idx) => {
        this._tone({ type: 'triangle', freq: n, duration: 0.18, gain: 0.16, delay: idx * 0.055 });
      });
      return;
    }

    if (isTSpin || lines >= 4) {
      // Heavy neon synth arpeggio for TETRIS / T-Spin
      const chord = isTSpin ? [1, 1.25, 1.5, 2] : [1, 1.25, 1.5, 1.875, 2];
      chord.forEach((ratio, idx) => {
        this._tone({
          type: isTSpin ? 'sawtooth' : 'triangle',
          freq: base * ratio,
          duration: 0.15,
          gain: isTSpin ? 0.12 : 0.16,
          delay: idx * 0.038,
        });
      });
      if (isB2B) {
        this._tone({ type: 'sine', freq: base * 2.5, endFreq: base * 3, duration: 0.18, gain: 0.13, delay: 0.14 });
      }
    } else {
      // Clean bright ascending chime for Single / Double / Triple
      for (let i = 0; i < Math.min(3, lines); i++) {
        this._tone({
          type: 'triangle',
          freq: base * Math.pow(1.189, i),
          duration: 0.11,
          gain: 0.14,
          delay: i * 0.04,
        });
      }
    }
  }

  playOffset() {
    this._tone({ type: 'triangle', freq: 580, endFreq: 980, duration: 0.09, gain: 0.14 });
    this._tone({ type: 'sine', freq: 880, endFreq: 1320, duration: 0.11, gain: 0.12, delay: 0.045 });
  }

  playAttackSend(lines = 2) {
    const startFreq = 360 + Math.min(8, lines) * 35;
    this._tone({ type: 'sawtooth', freq: startFreq, endFreq: startFreq * 1.9, duration: 0.13, gain: 0.09 });
  }

  playGarbageWarn(urgent = false) {
    if (urgent) {
      this._tone({ type: 'sawtooth', freq: 210, endFreq: 170, duration: 0.1, gain: 0.13 });
      this._tone({ type: 'sawtooth', freq: 210, endFreq: 170, duration: 0.1, gain: 0.13, delay: 0.13 });
    } else {
      this._tone({ type: 'square', freq: 165, endFreq: 130, duration: 0.11, gain: 0.09 });
    }
  }

  playGarbageRise() {
    this._tone({ type: 'sawtooth', freq: 110, endFreq: 65, duration: 0.14, gain: 0.14 });
  }

  playCountdown(isGo = false) {
    if (isGo) {
      this._tone({ type: 'triangle', freq: 880, duration: 0.22, gain: 0.18 });
      this._tone({ type: 'sine', freq: 1318.5, duration: 0.24, gain: 0.14, delay: 0.02 });
    } else {
      this._tone({ type: 'triangle', freq: 440, duration: 0.12, gain: 0.15 });
    }
  }

  playKO() {
    this._tone({ type: 'sawtooth', freq: 587.33, endFreq: 880, duration: 0.12, gain: 0.13 });
    this._tone({ type: 'triangle', freq: 1174.66, duration: 0.18, gain: 0.15, delay: 0.07 });
  }

  playResult(isWin = true) {
    if (isWin) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        this._tone({ type: 'triangle', freq, duration: 0.22, gain: 0.16, delay: idx * 0.08 });
      });
    } else {
      [392, 349.23, 311.13, 261.63].forEach((freq, idx) => {
        this._tone({ type: 'sawtooth', freq, duration: 0.2, gain: 0.11, delay: idx * 0.09 });
      });
    }
  }
}

export const tetrisAudio = new TetrisAudio();
export default tetrisAudio;
