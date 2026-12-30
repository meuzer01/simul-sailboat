/** Rendu Web Audio de l'ambiance : joue ce que décide SoundDirector. Tous les instants sont ceux du contexte audio (s). */
import { Rng } from '@/core/rng';
import type { Shot, ShotKind, SoundFrame } from './soundDirector';
import { SYNTH_RATE, bandNoise, crySample, flapSample, lapSample, seaSlamSample, snapSample, tearSample, wingsSample } from './synth';

/** Niveau général de l'ambiance (les gains de SoundDirector sont ceux de la bande-son de la vidéo). */
const LEVEL = 1.4;
const VARIANTS: Record<ShotKind, { count: number; make: (rng: Rng) => Float32Array }> = {
  battement: { count: 8, make: flapSample },
  claquement: { count: 3, make: snapSample },
  clapot: { count: 6, make: lapSample },
  cri: { count: 5, make: crySample },
  ailes: { count: 3, make: wingsSample },
  paquet: { count: 4, make: seaSlamSample },
  dechirure: { count: 1, make: tearSample },
};
/** Au-delà, un son bref de plus ne s'entendrait pas : on le laisse tomber. */
const MAX_VOICES = 32;

class Bed {
  private readonly gain: GainNode;
  private readonly tone: BiquadFilterNode;
  private level = -1;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, buffer: AudioBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    src.connect(this.tone).connect(this.gain).connect(out);
    src.start();
  }

  set(level: number, cutoff: number, at: number): void {
    // Un réglage par image suffit largement : on saute les changements inaudibles.
    if (Math.abs(level - this.level) <= 0.03 * Math.max(level, this.level)) return;
    this.level = level;
    this.gain.gain.setTargetAtTime(level, at, 0.12);
    this.tone.frequency.setTargetAtTime(Math.min(cutoff, this.ctx.sampleRate / 2), at, 0.3);
  }
}

export class SoundVoices {
  private readonly out: GainNode;
  private readonly wind: Bed;
  private readonly water: Bed;
  private readonly samples = {} as Record<ShotKind, AudioBuffer[]>;
  private playing = 0;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode) {
    const rng = new Rng(265); // toujours les mêmes échantillons
    this.out = ctx.createGain();
    this.out.gain.value = LEVEL;
    this.out.connect(out);
    // Deux canaux tirés à part : le souffle entoure l'auditeur.
    const stereo = (seconds: number, lo: number, hi: number): AudioBuffer =>
      this.buffer([bandNoise(rng, seconds, lo, hi, true), bandNoise(rng, seconds, lo, hi, true)]);
    this.wind = new Bed(ctx, this.out, stereo(5, 110, 900));
    this.water = new Bed(ctx, this.out, stereo(4, 350, 3000));
    for (const kind of Object.keys(VARIANTS) as ShotKind[]) {
      const { count, make } = VARIANTS[kind];
      this.samples[kind] = Array.from({ length: count }, () => this.buffer([make(rng)]));
    }
  }

  play(frame: Readonly<SoundFrame>, at: number): void {
    this.wind.set(frame.wind.gain, frame.wind.cutoff, at);
    this.water.set(frame.water.gain, frame.water.cutoff, at);
    for (const shot of frame.shots) this.shoot(shot, at);
  }

  dispose(): void {
    this.out.disconnect();
  }

  private shoot(shot: Shot, at: number): void {
    if (this.playing >= MAX_VOICES) return;
    const list = this.samples[shot.kind];
    const src = this.ctx.createBufferSource();
    src.buffer = list[Math.floor(shot.variant * list.length)]!;
    src.playbackRate.value = shot.rate;
    const gain = this.ctx.createGain();
    gain.gain.value = shot.gain;
    const pan = this.ctx.createStereoPanner();
    pan.pan.value = shot.pan;
    src.connect(gain).connect(pan).connect(this.out);
    this.playing++;
    src.onended = () => {
      this.playing--;
      pan.disconnect();
    };
    src.start(at + shot.delay);
  }

  private buffer(channels: Float32Array[]): AudioBuffer {
    const b = this.ctx.createBuffer(channels.length, channels[0]!.length, SYNTH_RATE);
    channels.forEach((data, i) => b.getChannelData(i).set(data));
    return b;
  }
}
