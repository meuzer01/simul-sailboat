/**
 * Fabrique des échantillons sonores par calcul (sans Web Audio, testable sous
 * Node) : bruits filtrés en boucle, battement et claquement de toile, clapot,
 * cri et ailes de mouette. Mêmes recettes que la bande-son de la vidéo de démonstration.
 * Les niveaux sont normalisés : écart-type 1 pour les bruits, crête 1 pour les cris.
 */
import type { Rng } from '@/core/rng';

/** Fréquence d'échantillonnage : 24 kHz suffisent, rien ne dépasse 7 kHz. */
export const SYNTH_RATE = 24000;
const { PI, exp, sin, cos, min, max, sqrt, abs } = Math;

/** Filtre passe-bas ou passe-haut (biquad), appliqué sur place. Deux tours de boucle : le raccord est invisible. */
function filter(x: Float32Array, type: 'bas' | 'haut', freq: number, loop: boolean): void {
  const w = (2 * PI * freq) / SYNTH_RATE;
  const alpha = sin(w) / (2 * 0.707);
  const c = cos(w);
  const a0 = 1 + alpha;
  const b1 = (type === 'bas' ? 1 - c : -(1 + c)) / a0;
  const b0 = abs(b1) / 2;
  const a1 = (-2 * c) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const input = x.slice();
  for (let pass = loop ? 0 : 1; pass < 2; pass++) {
    for (let i = 0; i < x.length; i++) {
      const v = input[i]!;
      const y = b0 * (v + x2) + b1 * x1 - a1 * y1 - a2 * y2;
      x2 = x1;
      x1 = v;
      y2 = y1;
      y1 = y;
      x[i] = y;
    }
  }
}

/** Bruit limité à la bande [lo, hi] Hz, écart-type 1 ; `loop` = se répète sans raccord audible. */
export function bandNoise(rng: Rng, seconds: number, lo: number, hi: number, loop = false): Float32Array {
  const x = new Float32Array(Math.round(seconds * SYNTH_RATE));
  for (let i = 0; i < x.length; i++) x[i] = rng.next() * 2 - 1;
  filter(x, 'haut', lo, loop);
  filter(x, 'bas', hi, loop);
  let sum = 0;
  for (const v of x) sum += v * v;
  const k = 1 / sqrt(sum / x.length || 1);
  for (let i = 0; i < x.length; i++) x[i]! *= k;
  return x;
}

const shaped = (x: Float32Array, env: (t: number) => number): Float32Array => x.map((v, i) => v * env(i / SYNTH_RATE));

/** Un battement de toile (faseyement). */
export const flapSample = (rng: Rng): Float32Array =>
  shaped(bandNoise(rng, 0.2, 110, 800), (t) => min(1, t / 0.004) * exp(-t / 0.032) * min(1, (0.2 - t) / 0.03));

/** La voile claque : coup sourd de la toile qui se tend, attaque sèche. */
export function snapSample(rng: Rng): Float32Array {
  const crack = bandNoise(rng, 0.9, 180, 2600);
  const cloth = bandNoise(rng, 0.9, 80, 500);
  return crack.map((c, i) => {
    const t = i / SYNTH_RATE;
    const body = sin(2 * PI * (62 * t + 2.2 * (1 - exp(-t / 0.08)))) * exp(-t / 0.16) * min(1, t / 0.005);
    return (0.9 * body + 0.4 * cloth[i]! * exp(-t / 0.09) + 0.45 * c * exp(-t / 0.022) * min(1, t / 0.002)) * min(1, (0.9 - t) / 0.1);
  });
}

/** Une petite vague contre la coque, avec deux ou trois glouglous. */
export function lapSample(rng: Rng): Float32Array {
  const length = 0.55;
  const splash = bandNoise(rng, length, 260, 1500);
  const x = shaped(splash, (t) => sin(PI * min(1, t / 0.4)) ** 2 * exp(-t / 0.22));
  const bubbles = 2 + Math.floor(rng.next() * 2);
  for (let b = 0; b < bubbles; b++) {
    const at = rng.range(0.05, 0.38);
    const f = rng.range(320, 620);
    const n = Math.round(0.07 * SYNTH_RATE);
    const start = Math.round(at * SYNTH_RATE);
    for (let i = 0; i < n; i++) {
      const t = i / SYNTH_RATE;
      x[start + i]! += 0.5 * sin(2 * PI * (f * t + 0.5 * f * 7 * t * t)) * sin((PI * i) / n) ** 2;
    }
  }
  return x;
}

/** Cri de mouette rieuse : un ou deux « kriâ » rauques qui montent puis retombent. */
export function crySample(rng: Rng): Float32Array {
  const calls = 1 + Math.floor(rng.next() * 2);
  const length = 0.42;
  const x = new Float32Array(Math.round((calls * 0.5 + 0.05) * SYNTH_RATE));
  const rasp = bandNoise(rng, length, 1200, 5000);
  for (let c = 0; c < calls; c++) {
    const top = rng.range(1050, 1300);
    const rough = rng.range(55, 80);
    const start = Math.round(c * 0.5 * SYNTH_RATE);
    let phase = 0;
    for (let i = 0; i < rasp.length; i++) {
      const t = i / SYNTH_RATE;
      const u = t / length;
      const f = top * (0.72 + 0.28 * sin(PI * min(1, u * 1.9)) - 0.22 * max(0, u - 0.35)) * (1 + 0.015 * sin(2 * PI * 28 * t));
      phase += (2 * PI * f) / SYNTH_RATE;
      const tone = 0.55 * sin(phase) + 0.6 * sin(2 * phase) + 0.35 * sin(3 * phase) + 0.14 * sin(4 * phase);
      const grain = 1 - 0.45 * (0.5 + 0.5 * sin(2 * PI * rough * t));
      const env = min(1, t / 0.03) * min(1, (length - t) / 0.16) * (c === 0 ? 1 : 0.75);
      x[start + i]! += (tone * grain + 0.1 * rasp[i]!) * env;
    }
  }
  const peak = x.reduce((m, v) => max(m, abs(v)), 0);
  return x.map((v) => v / peak);
}

/** Envol : une dizaine de coups d'ailes, vifs puis qui s'éloignent. */
export function wingsSample(rng: Rng): Float32Array {
  const length = 1.7;
  const x = new Float32Array(Math.round(length * SYNTH_RATE));
  for (let at = 0, beat = 0; at < length - 0.12; at += rng.range(0.115, 0.15), beat++) {
    const puff = bandNoise(rng, 0.09, 350, 2400);
    const start = Math.round(at * SYNTH_RATE);
    const gain = rng.range(0.7, 1) * exp(-at / 0.8);
    for (let i = 0; i < puff.length; i++) x[start + i]! += gain * puff[i]! * sin((PI * i) / puff.length) ** 2;
  }
  return x;
}

/** L'étrave tape dans une vague : coup sourd de la coque, puis l'eau qui jaillit et retombe. */
export function seaSlamSample(rng: Rng): Float32Array {
  const length = 1.5;
  const burst = bandNoise(rng, length, 250, 5200);
  const fall = bandNoise(rng, length, 900, 6500);
  const hull = bandNoise(rng, length, 50, 240);
  const second = rng.range(0.3, 0.45);
  return burst.map((b, i) => {
    const t = i / SYNTH_RATE;
    const thud = sin(2 * PI * (48 * t + 2.4 * (1 - exp(-t / 0.07)))) * exp(-t / 0.17) * min(1, t / 0.006);
    const splash = b * min(1, t / 0.03) * exp(-t / 0.24);
    const drops = t < second ? 0 : fall[i]! * min(1, (t - second) / 0.08) * exp(-(t - second) / 0.3);
    return (0.95 * thud + 0.35 * hull[i]! * exp(-t / 0.12) + 0.34 * splash + 0.13 * drops) * min(1, (length - t) / 0.2);
  });
}

/** Une explosion de vieux diesel : coup sourd dans la coque, cognement de l'injection, bouffée à l'échappement. */
function addStroke(out: Float32Array, at: number, power: number, rng: Rng, noise: Record<'knock' | 'puff', Float32Array>, loop: boolean): void {
  const n = Math.round(0.24 * SYNTH_RATE);
  const from = Math.floor(rng.next() * (noise.knock.length - n));
  const pitch = rng.range(0.96, 1.04);
  for (let i = 0; i < n; i++) {
    const j = at + i;
    if (!loop && j >= out.length) return;
    const t = i / SYNTH_RATE;
    const thud = sin(2 * PI * pitch * (72 * t + 2.1 * (1 - exp(-t / 0.018)))) * exp(-t / 0.05);
    const block = sin(2 * PI * pitch * 265 * t) * exp(-t / 0.024) + 0.7 * sin(2 * PI * pitch * 610 * t) * exp(-t / 0.012);
    const knock = noise.knock[from + i]! * exp(-t / 0.007);
    const puff = noise.puff[from + i]! * min(1, t / 0.012) * exp(-t / 0.045);
    out[j % out.length]! += power * min(1, t / 0.0015) * (1 * thud + 0.95 * block + 0.45 * knock + 0.5 * puff);
  }
}

const engineNoise = (rng: Rng): Record<'knock' | 'puff', Float32Array> => ({ knock: bandNoise(rng, 1.5, 1300, 5200), puff: bandNoise(rng, 1.5, 180, 1100) });

/** Boucle d'un diesel monocylindre à `beat` explosions par seconde, jamais deux fois tout à fait la même. Écart-type 1. */
export function dieselLoop(rng: Rng, beat: number, strokes: number): Float32Array {
  const period = SYNTH_RATE / beat;
  const x = new Float32Array(Math.round(strokes * period));
  const noise = engineNoise(rng);
  // Eau de refroidissement crachée à l'échappement, et mécanique qui tourne.
  const water = bandNoise(rng, x.length / SYNTH_RATE, 900, 4200, true);
  const gears = bandNoise(rng, x.length / SYNTH_RATE, 180, 700, true);
  for (let i = 0; i < x.length; i++) {
    const u = (i / period) % 1;
    x[i] = 0.07 * water[i]! * (0.35 + exp(-(((u - 0.22) / 0.16) ** 2))) + 0.07 * gears[i]!;
  }
  for (let k = 0; k < strokes; k++) {
    addStroke(x, Math.round((k + rng.range(0, 0.035)) * period), rng.range(0.82, 1.12), rng, noise, true);
    // Clapet : petit bruit sec entre deux explosions.
    addStroke(x, Math.round((k + 0.5 + rng.range(0, 0.03)) * period), 0.14, rng, noise, true);
  }
  let sum = 0;
  for (const v of x) sum += v * v;
  const k = 1 / sqrt(sum / x.length || 1);
  return x.map((v) => v * k);
}

/** Démarreur : il peine à chaque compression, puis les premières explosions partent. */
export function starterSample(rng: Rng): Float32Array {
  const length = 1.6;
  const x = new Float32Array(Math.round(length * SYNTH_RATE));
  const gears = bandNoise(rng, length, 350, 2200);
  let phase = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SYNTH_RATE;
    const effort = 0.5 + 0.5 * sin(2 * PI * (3.4 * t + 0.6 * t * t));
    phase += (2 * PI * (150 + 70 * effort + 30 * t)) / SYNTH_RATE;
    const env = min(1, t / 0.03) * min(1, max(0, 1.42 - t) / 0.08);
    x[i] = env * (0.5 + 0.5 * effort) * (0.45 * sin(phase) + 0.28 * sin(3 * phase) + 0.16 * sin(7 * phase) + 0.3 * gears[i]!);
  }
  const noise = engineNoise(rng);
  for (const [at, power] of [[0.95, 0.5], [1.2, 0.8], [1.4, 1.1]] as const) addStroke(x, Math.round(at * SYNTH_RATE), power, rng, noise, false);
  return x;
}

/** Arrêt : trois ou quatre coups de plus en plus lents, puis un dernier souffle. */
export function stopSample(rng: Rng): Float32Array {
  const x = new Float32Array(Math.round(1.6 * SYNTH_RATE));
  const noise = engineNoise(rng);
  let at = 0.08;
  for (const [gap, power] of [[0.19, 1], [0.24, 0.8], [0.33, 0.55], [0.4, 0.3]] as const) {
    addStroke(x, Math.round(at * SYNTH_RATE), power, rng, noise, false);
    at += gap;
  }
  return x;
}

/** Coque contre un ponton : coup sourd, bois qui craque, puis quelques éclats qui retombent. */
export function dockHitSample(rng: Rng): Float32Array {
  const length = 1.1;
  const crack = bandNoise(rng, length, 700, 4200);
  const wood = bandNoise(rng, length, 160, 900);
  const creak = rng.range(0.1, 0.16);
  const chips = [0.34, 0.47, 0.62].map((t) => t + rng.range(-0.05, 0.05));
  return crack.map((c, i) => {
    const t = i / SYNTH_RATE;
    const thud = sin(2 * PI * (62 * t + 1.8 * (1 - exp(-t / 0.03)))) * exp(-t / 0.13);
    const plank = (sin(2 * PI * 215 * t) + 0.5 * sin(2 * PI * 487 * t)) * exp(-t / 0.05);
    const split = t < creak ? 0 : wood[i]! * exp(-(t - creak) / 0.07);
    let bits = 0;
    for (const at of chips) if (t > at) bits += c * exp(-(t - at) / 0.012);
    return min(1, t / 0.003) * (1.1 * thud + 0.45 * plank + 0.5 * c * exp(-t / 0.02) + 0.3 * wood[i]! * exp(-t / 0.09) + 0.3 * split + 0.1 * bits) * min(1, (length - t) / 0.1);
  });
}

/** Le spi se déchire : un craquement de toile qui file, de plus en plus aigu, et un dernier claquement. */
export function tearSample(rng: Rng): Float32Array {
  const length = 1.3;
  const cloth = bandNoise(rng, length, 700, 6500);
  const body = bandNoise(rng, length, 120, 700);
  let phase = 0;
  return cloth.map((c, i) => {
    const t = i / SYNTH_RATE;
    phase += (70 + 190 * min(1, t / 0.7)) / SYNTH_RATE;
    const threads = (1 - (phase % 1)) ** 3; // les fils cèdent un à un
    const rip = t < 0.75 ? min(1, t / 0.01) * (0.55 + 0.45 * t) : exp(-(t - 0.75) / 0.05);
    const snap = t < 0.75 ? 0 : exp(-(t - 0.75) / 0.09);
    return (0.75 * c * threads * rip + 0.9 * body[i]! * snap + 0.35 * body[i]! * exp(-t / 0.08)) * min(1, (length - t) / 0.1);
  });
}

/** Corne de brume (corne à gaz du comité) : anche grave et nasillarde, attaque franche, note qui retombe à la fin. */
export function hornSample(rng: Rng, seconds: number): Float32Array {
  const tail = 0.35;
  const breath = bandNoise(rng, seconds + tail, 500, 3500);
  let phase = 0;
  let peak = 0;
  const x = breath.map((n, i) => {
    const t = i / SYNTH_RATE;
    const end = max(0, t - seconds);
    phase += (2 * PI * 233 * (1 - 0.12 * exp(-t / 0.035)) * (1 - 0.25 * min(1, end / tail)) * (1 + 0.003 * sin(2 * PI * 5.3 * t))) / SYNTH_RATE;
    let reed = 0;
    // Harmoniques renforcées vers 700 et 1 400 Hz : c'est le pavillon qui donne ce timbre.
    for (let k = 1; k <= 12; k++) {
      const f = 233 * k;
      const bell = 0.35 + exp(-(((f - 700) / 260) ** 2)) + 0.7 * exp(-(((f - 1400) / 400) ** 2));
      reed += (bell / sqrt(k)) * sin(k * phase + k * k * 0.7);
    }
    const v = min(1, t / 0.03) * exp(-end / 0.07) * min(1, (seconds + tail - t) / 0.05) * (reed + 0.12 * n);
    peak = max(peak, abs(v));
    return v;
  });
  return x.map((v) => v / peak);
}
