// frontend_new/src/utils/tetrisAudio.js
// Procedural Cyber Neon Arcade Synthesizer (Web Audio API SFX) +
// Dual-Track Dynamic BGM Manager (/audio/Apex_Pursuit.mp3 & /audio/vertical_drop.mp3)
// with 500ms anti-race crossfade, autoplay unlock recovery, and persistent mute/volume controls.

export const BGM_CONFIG = {
  main: {
    src: '/audio/Apex_Pursuit.mp3',
    battleVolume: 0.28,
    ambientVolume: 0.15,
  },
  intense: {
    src: '/audio/vertical_drop.mp3',
    battleVolume: 0.30,
    ambientVolume: 0.16,
  },
};

const DEFAULT_CROSSFADE_MS = 500;
const FADE_TICK_MS = 25;

function clampVolume(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

class TetrisAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;      // Master mute (top-bar 🔊/🔇 quick button)
    this.sfxMuted = false;   // Independent SFX mute
    this.bgmMuted = false;   // Independent BGM mute
    this.bgmVolume = 1.0;    // User BGM volume scale (0.0 ~ 1.5, default 1.0 => 0.28 / 0.30)
    this.lastSoftDropAt = 0;

    // Dual-track HTMLAudioElement state
    this.bgmElements = { main: null, intense: null };
    this.bgmActive = false;
    this.desiredTrack = null; // 'main' | 'intense' | null
    this.bgmMode = 'battle';  // 'battle' | 'ambient'
    this.fadeTimerId = null;
    this.autoplayBlocked = false;
    this._unlockHandler = null;

    this._loadPrefs();
  }

  _loadPrefs() {
    try {
      if (localStorage.getItem('tetris_muted') === '1') this.muted = true;
      if (localStorage.getItem('tetris_sfx_muted') === '1') this.sfxMuted = true;
      if (localStorage.getItem('tetris_bgm_muted') === '1') this.bgmMuted = true;
      const savedVol = localStorage.getItem('tetris_bgm_vol');
      if (savedVol !== null) {
        const parsed = Number(savedVol);
        if (Number.isFinite(parsed)) {
          this.bgmVolume = Math.max(0, Math.min(1.5, parsed));
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }

  _savePref(key, val) {
    try {
      localStorage.setItem(key, String(val));
    } catch {
      // Ignore storage access errors
    }
  }

  // ===========================================================================
  // Dual-Track BGM Subsystem (HTMLAudioElement x2 + Anti-Race Crossfade)
  // ===========================================================================
  _ensureBgmElements() {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.bgmElements.main) {
      const mainEl = new Audio(BGM_CONFIG.main.src);
      mainEl.loop = true;
      mainEl.preload = 'auto';
      mainEl.volume = 0;
      this.bgmElements.main = mainEl;
    }
    if (!this.bgmElements.intense) {
      const intenseEl = new Audio(BGM_CONFIG.intense.src);
      intenseEl.loop = true;
      intenseEl.preload = 'auto';
      intenseEl.volume = 0;
      this.bgmElements.intense = intenseEl;
    }
    return this.bgmElements;
  }

  _getEffectiveTrackTarget(trackKey) {
    const cfg = BGM_CONFIG[trackKey];
    if (!cfg) return 0;
    if (this.isBgmEffectivelyMuted()) return 0;
    const base = this.bgmMode === 'ambient' ? cfg.ambientVolume : cfg.battleVolume;
    return clampVolume(base * this.bgmVolume);
  }

  _cancelFade() {
    if (this.fadeTimerId !== null) {
      clearInterval(this.fadeTimerId);
      this.fadeTimerId = null;
    }
  }

  _bindAutoplayUnlock() {
    if (typeof window === 'undefined' || this._unlockHandler) return;
    this._unlockHandler = () => {
      this.unlockAudio();
    };
    window.addEventListener('pointerdown', this._unlockHandler, { capture: true, passive: true });
    window.addEventListener('keydown', this._unlockHandler, { capture: true, passive: true });
  }

  _unbindAutoplayUnlock() {
    if (typeof window === 'undefined' || !this._unlockHandler) return;
    window.removeEventListener('pointerdown', this._unlockHandler, { capture: true });
    window.removeEventListener('keydown', this._unlockHandler, { capture: true });
    this._unlockHandler = null;
  }

  _safePlay(audioEl) {
    if (!audioEl) return;
    try {
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise
          .then(() => {
            this.autoplayBlocked = false;
            this._unbindAutoplayUnlock();
          })
          .catch(() => {
            this.autoplayBlocked = true;
            this._bindAutoplayUnlock();
          });
      }
    } catch {
      this.autoplayBlocked = true;
      this._bindAutoplayUnlock();
    }
  }

  // Called on user interaction (keypress / gamepad tap / UI button click) to recover blocked BGM
  unlockAudio() {
    if (!this.isSfxEffectivelyMuted() && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.bgmActive || !this.desiredTrack || this.isBgmEffectivelyMuted()) {
      if (!this.bgmActive) this._unbindAutoplayUnlock();
      return;
    }
    const els = this._ensureBgmElements();
    if (!els) return;
    const activeEl = els[this.desiredTrack];
    if (activeEl && activeEl.paused) {
      activeEl.volume = this._getEffectiveTrackTarget(this.desiredTrack);
      this._safePlay(activeEl);
    } else {
      this.autoplayBlocked = false;
      this._unbindAutoplayUnlock();
    }
  }

  _runCrossfade(durationMs = DEFAULT_CROSSFADE_MS, { resetOnStop = false } = {}) {
    this._cancelFade();
    const els = this._ensureBgmElements();
    if (!els) return;

    const targetMain =
      this.bgmActive && this.desiredTrack === 'main' ? this._getEffectiveTrackTarget('main') : 0;
    const targetIntense =
      this.bgmActive && this.desiredTrack === 'intense'
        ? this._getEffectiveTrackTarget('intense')
        : 0;

    // If effectively muted while bgmActive, pause immediately while retaining desiredTrack state
    if (this.bgmActive && this.isBgmEffectivelyMuted()) {
      els.main.volume = 0;
      els.intense.volume = 0;
      if (!els.main.paused) els.main.pause();
      if (!els.intense.paused) els.intense.pause();
      return;
    }

    // Ensure incoming active track is playing before ramping volume up
    if (targetMain > 0 && els.main.paused) {
      els.main.volume = clampVolume(els.main.volume);
      this._safePlay(els.main);
    }
    if (targetIntense > 0 && els.intense.paused) {
      els.intense.volume = clampVolume(els.intense.volume);
      this._safePlay(els.intense);
    }

    const startMain = els.main.paused && targetMain === 0 ? 0 : clampVolume(els.main.volume);
    const startIntense =
      els.intense.paused && targetIntense === 0 ? 0 : clampVolume(els.intense.volume);

    if (durationMs <= 0 || (startMain === targetMain && startIntense === targetIntense)) {
      this._finalizeTrackState(els.main, targetMain, resetOnStop || !this.bgmActive);
      this._finalizeTrackState(els.intense, targetIntense, resetOnStop || !this.bgmActive);
      return;
    }

    const startedAt =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    this.fadeTimerId = setInterval(() => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs));

      els.main.volume = clampVolume(startMain + (targetMain - startMain) * progress);
      els.intense.volume = clampVolume(startIntense + (targetIntense - startIntense) * progress);

      if (progress >= 1) {
        this._cancelFade();
        this._finalizeTrackState(els.main, targetMain, resetOnStop || !this.bgmActive);
        this._finalizeTrackState(els.intense, targetIntense, resetOnStop || !this.bgmActive);
      }
    }, FADE_TICK_MS);
  }

  _finalizeTrackState(audioEl, targetVol, resetTimeIfZero) {
    if (!audioEl) return;
    if (targetVol <= 0.0001) {
      audioEl.volume = 0;
      if (!audioEl.paused) audioEl.pause();
      if (resetTimeIfZero) {
        try {
          audioEl.currentTime = 0;
        } catch {
          // Ignore seek error before metadata loads
        }
      }
    } else {
      audioEl.volume = clampVolume(targetVol);
    }
  }

  /**
   * Start playing specified BGM track ('main' | 'intense')
   * @param {'main' | 'intense'} track
   * @param {{ mode?: 'battle' | 'ambient', fadeMs?: number, reset?: boolean }} options
   */
  playBgm(track = 'main', { mode = 'battle', fadeMs = DEFAULT_CROSSFADE_MS, reset = false } = {}) {
    const validTrack = track === 'intense' ? 'intense' : 'main';
    const nextMode = mode === 'ambient' ? 'ambient' : 'battle';
    const els = this._ensureBgmElements();

    if (reset && els && els[validTrack]) {
      try {
        els[validTrack].currentTime = 0;
      } catch {
        // Ignore seek error before metadata loads
      }
    }

    const isSameState =
      this.bgmActive &&
      this.desiredTrack === validTrack &&
      this.bgmMode === nextMode &&
      !reset;

    this.bgmActive = true;
    this.desiredTrack = validTrack;
    this.bgmMode = nextMode;

    if (isSameState) {
      // Still attempt unlock in case previous autoplay attempt was blocked
      this.unlockAudio();
      return;
    }

    this._runCrossfade(fadeMs);
  }

  /**
   * Smoothly crossfade (~500ms) between 'main' and 'intense' tracks
   * @param {'main' | 'intense'} track
   * @param {{ mode?: 'battle' | 'ambient', fadeMs?: number }} options
   */
  switchBgm(track, { mode, fadeMs = DEFAULT_CROSSFADE_MS } = {}) {
    const validTrack = track === 'intense' ? 'intense' : 'main';
    const nextMode = mode ? (mode === 'ambient' ? 'ambient' : 'battle') : this.bgmMode;

    if (this.bgmActive && this.desiredTrack === validTrack && this.bgmMode === nextMode) {
      this.unlockAudio();
      return;
    }

    this.bgmActive = true;
    this.desiredTrack = validTrack;
    this.bgmMode = nextMode;
    this._runCrossfade(fadeMs);
  }

  /**
   * Fade out (or immediately stop) both tracks and reset currentTime = 0
   * @param {{ immediate?: boolean, fadeMs?: number }} options
   */
  stopBgm({ immediate = false, fadeMs = 320 } = {}) {
    this.bgmActive = false;
    this.desiredTrack = null;
    this.autoplayBlocked = false;
    this._unbindAutoplayUnlock();
    this._cancelFade();

    const { main, intense } = this.bgmElements;
    if (!main && !intense) return;

    if (immediate || fadeMs <= 0 || this.isBgmEffectivelyMuted()) {
      this._finalizeTrackState(main, 0, true);
      this._finalizeTrackState(intense, 0, true);
      return;
    }

    this._runCrossfade(fadeMs, { resetOnStop: true });
  }

  setBgmMuted(muted) {
    this.bgmMuted = Boolean(muted);
    this._savePref('tetris_bgm_muted', this.bgmMuted ? '1' : '0');
    if (this.bgmActive) {
      this._runCrossfade(180);
    }
    return this.bgmMuted;
  }

  isBgmMuted() {
    return this.bgmMuted;
  }

  isBgmEffectivelyMuted() {
    return this.muted || this.bgmMuted;
  }

  setBgmVolume(vol) {
    const parsed = Number(vol);
    if (!Number.isFinite(parsed)) return this.bgmVolume;
    this.bgmVolume = Math.max(0, Math.min(1.5, parsed));
    this._savePref('tetris_bgm_vol', this.bgmVolume);

    if (this.bgmActive && this.desiredTrack && !this.isBgmEffectivelyMuted()) {
      // Smoothly adjust active track volume without interrupting playback
      this._runCrossfade(120);
    }
    return this.bgmVolume;
  }

  getBgmVolume() {
    return this.bgmVolume;
  }

  getCurrentBgmTrack() {
    return this.bgmActive ? this.desiredTrack : null;
  }

  // ===========================================================================
  // Master & SFX Mute Controls + Web Audio Procedural Synthesizer
  // ===========================================================================
  isSfxEffectivelyMuted() {
    return this.muted || this.sfxMuted;
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
    this._savePref('tetris_sfx_muted', this.sfxMuted ? '1' : '0');
    return this.sfxMuted;
  }

  isSfxMuted() {
    return this.sfxMuted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._savePref('tetris_muted', this.muted ? '1' : '0');

    // If unmuting master while both sub-channels were muted, unmute sub-channels too
    if (!this.muted && this.bgmMuted && this.sfxMuted) {
      this.bgmMuted = false;
      this.sfxMuted = false;
      this._savePref('tetris_bgm_muted', '0');
      this._savePref('tetris_sfx_muted', '0');
    }

    if (this.bgmActive) {
      this._runCrossfade(180);
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  isMuted() {
    return this.muted;
  }

  _ensureCtx() {
    // Opportunistically recover blocked BGM on any SFX user action
    if (this.autoplayBlocked) {
      this.unlockAudio();
    }
    if (this.isSfxEffectivelyMuted()) return null;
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
