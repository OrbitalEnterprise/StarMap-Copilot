/**
 * audio.js — Hintergrundmusik-Controller für StarMap Copilot
 *
 * Priorität:
 *   1. Lokal gewählte Test-Audiodatei (im Tab Daten & Sync)
 *   2. Eigene Musikdatei im Repository:
 *      ./assets/audio/ambient.mp3  (oder .ogg / .wav)
 *   3. Sanfter integrierter Web-Audio Space-Ambient-Synth (Fallback, bis eigene Musik vorliegt)
 */

const VOL_STORAGE_KEY = 'starmap_audio_vol';
const DEFAULT_TRACKS = [
  './assets/audio/ambient.mp3',
  './assets/audio/ambient.ogg',
  './assets/audio/ambient.wav'
];

export class StarmapAudio {
  constructor() {
    this.isPlaying = false;
    this.volume = 0.35;
    try {
      const saved = parseFloat(localStorage.getItem(VOL_STORAGE_KEY));
      if (!Number.isNaN(saved) && saved >= 0 && saved <= 1) this.volume = saved;
    } catch (_) {}

    this.audioEl = null;
    this.customObjectUrl = null;
    this.customTrackName = null;
    this.activeMode = 'none'; // 'file' | 'synth' | 'none'

    // Web Audio API Space-Ambient Fallback
    this.audioCtx = null;
    this.synthGain = null;
    this.synthNodes = [];
  }

  getVolume() {
    return this.volume;
  }

  setVolume(val) {
    const v = Math.max(0, Math.min(1, Number(val)));
    if (Number.isNaN(v)) return;
    this.volume = v;
    try { localStorage.setItem(VOL_STORAGE_KEY, String(v)); } catch (_) {}

    if (this.audioEl) {
      this.audioEl.volume = this.volume;
    }
    if (this.synthGain && this.audioCtx) {
      this.synthGain.gain.setTargetAtTime(this.volume * 0.22, this.audioCtx.currentTime, 0.08);
    }
  }

  setLocalFile(file) {
    if (!file) return;
    if (this.customObjectUrl) URL.revokeObjectURL(this.customObjectUrl);
    this.customObjectUrl = URL.createObjectURL(file);
    this.customTrackName = file.name;
    // Reset existing audio element so the new file loads cleanly
    this._stopFile();
    this._stopSynth();
    this.isPlaying = false;
  }

  async toggle() {
    if (this.isPlaying) {
      this.stop();
      return { playing: false, mode: 'none' };
    }
    return this.play();
  }

  async play() {
    // 1. Try custom local test track or repository assets/audio/ambient.(mp3|ogg|wav)
    const candidates = this.customObjectUrl
      ? [this.customObjectUrl]
      : (typeof location !== 'undefined' && location.protocol === 'file:' ? [] : DEFAULT_TRACKS);

    for (const url of candidates) {
      const ok = await this._tryPlayFile(url);
      if (ok) {
        this.isPlaying = true;
        this.activeMode = 'file';
        return { playing: true, mode: 'file', label: this.customTrackName || url.split('/').pop() };
      }
    }

    // 2. Fallback: Gentle synthesized deep-space ambient pad via Web Audio API
    const synthOk = this._startSynth();
    this.isPlaying = synthOk;
    this.activeMode = synthOk ? 'synth' : 'none';
    return { playing: synthOk, mode: this.activeMode };
  }

  stop() {
    this._stopFile();
    this._stopSynth();
    this.isPlaying = false;
    this.activeMode = 'none';
  }

  _tryPlayFile(url) {
    return new Promise(resolve => {
      const el = new Audio();
      el.src = url;
      el.loop = true;
      el.preload = 'auto';
      el.volume = this.volume;

      let settled = false;
      const done = ok => {
        if (settled) return;
        settled = true;
        if (!ok) {
          el.pause();
          el.src = '';
        }
        resolve(ok);
      };

      el.addEventListener('error', () => done(false), { once: true });
      el.addEventListener('canplay', () => {
        el.play()
          .then(() => {
            this.audioEl = el;
            done(true);
          })
          .catch(() => done(false));
      }, { once: true });

      // Timeout safeguard if server hangs
      setTimeout(() => done(false), 2600);
      el.load();
    });
  }

  _stopFile() {
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch (_) {}
      this.audioEl = null;
    }
  }

  _startSynth() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return false;
      const ctx = this.audioCtx || new Ctx();
      this.audioCtx = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(Math.max(0.001, this.volume * 0.22), ctx.currentTime + 1.4);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, ctx.currentTime);
      filter.Q.setValueAtTime(1.2, ctx.currentTime);

      // Slow breathing LFO on filter cutoff for sci-fi drift
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.07, ctx.currentTime);
      lfoGain.gain.setValueAtTime(130, ctx.currentTime);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();

      filter.connect(master);
      master.connect(ctx.destination);

      // Deep space D-minor9 chord pad (D2, A2, E3, F3)
      const freqs = [73.42, 110.0, 164.81, 174.61];
      const nodes = [lfo, lfoGain, filter, master];
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(f, ctx.currentTime);
        osc.detune.setValueAtTime((idx - 1.5) * 4.5, ctx.currentTime);
        g.gain.setValueAtTime(idx === 0 ? 0.42 : 0.16, ctx.currentTime);
        osc.connect(g);
        g.connect(filter);
        osc.start();
        nodes.push(osc, g);
      });

      this.synthGain = master;
      this.synthNodes = nodes;
      return true;
    } catch (_) {
      return false;
    }
  }

  _stopSynth() {
    if (this.synthGain && this.audioCtx) {
      const now = this.audioCtx.currentTime;
      try {
        this.synthGain.gain.cancelScheduledValues(now);
        this.synthGain.gain.setTargetAtTime(0.0001, now, 0.08);
      } catch (_) {}
    }
    const oldNodes = this.synthNodes;
    this.synthNodes = [];
    this.synthGain = null;
    if (oldNodes.length) {
      setTimeout(() => {
        oldNodes.forEach(n => {
          try { if (typeof n.stop === 'function') n.stop(); } catch (_) {}
          try { if (typeof n.disconnect === 'function') n.disconnect(); } catch (_) {}
        });
      }, 260);
    }
  }
}
