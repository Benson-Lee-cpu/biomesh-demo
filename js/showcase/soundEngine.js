/*
 * Copyright (c) 2026 Bio Mesh × BumpMesh Rebuild Contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Pure Web Audio API Organic Sound Synthesizer (Zero external audio files)
 * Muted by default; synthesizes gentle water droplets, convection breeze chime,
 * and subtle wooden tactile UI clicks when enabled by the visitor.
 */

class OrganicSoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  _ensureContext() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.enabled) {
      this._ensureContext();
      this.playUiTick(520);
    }
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  /** Subtle warm wooden tactile click */
  playUiTick(freq = 340) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.52, now + 0.045);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Single organic water droplet plink */
  playWaterDrop(delaySec = 0, baseFreq = 780) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq * 0.72, t0);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.65, t0 + 0.065);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.15, t0 + 0.13);

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.055, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  }

  /** Gentle cascading percolation droplet sequence when simulating watering */
  playWaterSequence() {
    if (!this.enabled) return;
    const schedule = [0.04, 0.22, 0.39, 0.64, 0.88, 1.18, 1.45, 1.82, 2.25, 2.68];
    schedule.forEach((d, idx) => {
      const pitch = 680 + ((idx * 173) % 540);
      this.playWaterDrop(d, pitch);
    });
  }

  /** Soft harmonic breath chord when Bottom Lattice Ventilation toggles on */
  playAirflowChime(active) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = active ? [330, 495, 660] : [440, 330];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.05);
      gain.gain.setValueAtTime(0.0001, now + i * 0.05);
      gain.gain.linearRampToValueAtTime(0.024, now + i * 0.05 + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.05 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.05);
      osc.stop(now + i * 0.05 + 0.6);
    });
  }

  /** Soft camera shutter click for Recipe Card / High-Res capture */
  playShutter() {
    this.playUiTick(680);
    setTimeout(() => this.playUiTick(460), 55);
  }
}

export const soundEngine = new OrganicSoundEngine();
