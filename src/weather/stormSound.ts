/**
 * Sons de l'orage fabriqués dans le navigateur (Web Audio, aucun fichier à
 * télécharger) : bruit de la pluie en boucle et tonnerre. Les navigateurs
 * n'autorisent le son qu'après un premier clic ou une première touche.
 */
import { clamp, type Meters } from '@/core/units';

const MUTE_KEY = 'simulboat.son-coupe';
const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;

export class StormSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private rumble: AudioBuffer | null = null;
  private white: AudioBuffer | null = null;
  private off: boolean;

  constructor() {
    this.off = readMuted();
    for (const g of GESTURES) window.addEventListener(g, this.unlock, true);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  get muted(): boolean {
    return this.off;
  }

  setMuted(off: boolean): void {
    this.off = off;
    try {
      localStorage.setItem(MUTE_KEY, off ? '1' : '0');
    } catch { /* navigation privée : le choix vaut pour cette partie */ }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(off ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** Premier geste du joueur : ouvre le son. */
  private readonly unlock = (): void => {
    if (!this.ctx) this.start();
    if (!document.hidden) void this.ctx?.resume();
    if (this.ctx?.state === 'running') this.removeGestures();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) void this.ctx?.suspend();
    else void this.ctx?.resume();
  };

  private removeGestures(): void {
    for (const g of GESTURES) window.removeEventListener(g, this.unlock, true);
  }

  private start(): void {
    if (typeof AudioContext === 'undefined') return;
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.off ? 0 : 1;
    const limiter = ctx.createDynamicsCompressor(); // un coup proche ne sature pas
    this.master.connect(limiter).connect(ctx.destination);
    this.white = noise(ctx, 4, false);
    this.rumble = noise(ctx, 9, true);

    // Pluie : souffle clair, sans les graves ni les sifflantes.
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 500;
    const high = ctx.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 5200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.07, ctx.currentTime + 2);
    src.connect(low).connect(high).connect(gain).connect(this.master);
    src.start();
  }

  /** Tonnerre maintenant : proche = claquement sec puis roulement fort, loin = grondement sourd. */
  thunder(distance: Meters): void {
    const { ctx, master, rumble, white } = this;
    if (!ctx || !master || !rumble || !white || ctx.state !== 'running') return;
    const t = ctx.currentTime + 0.02;
    const near = clamp(1 - (distance - 700) / 3500, 0, 1);
    const length = 5 + 3 * Math.random();

    const src = ctx.createBufferSource();
    src.buffer = rumble;
    src.loop = true;
    src.playbackRate.value = 0.8 + 0.4 * Math.random();
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(180 + 900 * near * near, t);
    tone.frequency.exponentialRampToValueAtTime(110, t + length);
    // Roulement : plusieurs reprises de plus en plus faibles.
    const env = ctx.createGain();
    const peak = 0.35 + 0.85 * near;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(peak, t + 0.05 + 0.5 * (1 - near));
    for (let at = 0.7 + 0.3 * Math.random(); at < length - 0.8; at += 0.35 + 0.55 * Math.random()) {
      env.gain.linearRampToValueAtTime(peak * (0.25 + 0.6 * Math.random()) * Math.exp((-2 * at) / length), t + at);
    }
    env.gain.linearRampToValueAtTime(0.0001, t + length);
    src.connect(tone).connect(env).connect(master);
    src.start(t, Math.random() * 6);
    src.stop(t + length + 0.1);

    if (near > 0.55) {
      const crack = ctx.createBufferSource();
      crack.buffer = white;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.setValueAtTime(2200, t);
      band.frequency.exponentialRampToValueAtTime(350, t + 0.5);
      band.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9 * (near - 0.4), t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      crack.connect(band).connect(g).connect(master);
      crack.start(t, Math.random() * 3);
      crack.stop(t + 0.8);
    }
  }

  dispose(): void {
    this.removeGestures();
    document.removeEventListener('visibilitychange', this.onVisibility);
    void this.ctx?.close();
    this.ctx = null;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Bruit blanc, ou brun (graves : le roulement du tonnerre), normalisé. */
function noise(ctx: AudioContext, seconds: number, brown: boolean): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  let max = 0;
  for (let i = 0; i < data.length; i++) {
    const w = Math.random() * 2 - 1;
    last = brown ? (last + 0.02 * w) / 1.02 : w;
    data[i] = last;
    max = Math.max(max, Math.abs(last));
  }
  for (let i = 0; i < data.length; i++) data[i]! /= max;
  return buffer;
}
