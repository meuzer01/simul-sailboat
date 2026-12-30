/**
 * Conseils de RIS (lot « Pédagogie/UI ») : surveille la gîte moyenne et
 * propose de prendre un ris quand le bateau est trop toilé, ou de le larguer
 * quand le vent a molli. S'ajoute aux conseils d'une autre pédagogie (`inner`).
 */
import type { Advice, Pedagogy, PedagogySnapshot } from '@/contracts';
import { MAIN_LOWERED, MAIN_REEF_COUNT } from '@/contracts';
import { degToRad, kmhToMs, radToDeg } from '@/core/units';

/** Gîte moyenne au-delà de laquelle on conseille un ris (débutant : 25°). */
export const REEF_HEEL_LIMIT = degToRad(25);
/** En dessous de cette gîte, avec peu de vent, on peut larguer un ris. */
const SHAKE_OUT_HEEL = degToRad(10);
const SHAKE_OUT_WIND = kmhToMs(18);
/** Constante de temps de la moyenne de gîte (s) : on ignore les risées brèves. */
const HEEL_TAU = 3;

export class ReefAdvisor implements Pedagogy {
  private heelAvg = 0;
  private windAvg = 0;
  private lastTime: number | null = null;

  constructor(private readonly inner?: Pedagogy) {}

  evaluate(s: PedagogySnapshot): Advice[] {
    const base = this.inner?.evaluate(s) ?? [];
    const dt = this.lastTime === null || s.simTime < this.lastTime ? null : s.simTime - this.lastTime;
    this.lastTime = s.simTime;
    const heel = Math.abs(s.boat.heel);
    if (dt === null) {
      this.heelAvg = heel;
      this.windAvg = s.wind.speed;
    } else {
      const k = 1 - Math.exp(-dt / HEEL_TAU);
      this.heelAvg += (heel - this.heelAvg) * k;
      this.windAvg += (s.wind.speed - this.windAvg) * k;
    }
    const advice = reefAdvice(this.heelAvg, this.windAvg, s.controls.sails.mainReef ?? 0, s.controls.sails.jibFurl);
    return advice ? [...base, advice] : base;
  }
}

/** Conseil de ris pour une gîte moyenne et un vent donnés (fonction pure, testée). */
export function reefAdvice(heelAvg: number, windSpeed: number, reef: number, jibFurl: number): Advice | null {
  // Plus de toile du tout : aucun réglage de voile à conseiller (voir engineAdvice.ts).
  if (reef >= MAIN_LOWERED && jibFurl > 0.95) return null;
  const deg = radToDeg(heelAvg).toFixed(0);
  if (heelAvg > REEF_HEEL_LIMIT) {
    if (reef < MAIN_REEF_COUNT) {
      return {
        id: 'ris-prendre',
        severity: 'alerte',
        topic: 'gv',
        message: `Le bateau gîte trop (${deg}°) : prends un ris (touche P ou panneau « Grand-voile : ris »).`,
        detail:
          'Au-delà de 25° de gîte, la coque traîne, la dérive augmente et le bateau devient ardent (il veut lofer). ' +
          'Un ris réduit la grand-voile et abaisse son centre de poussée : moins de gîte, une barre plus douce, souvent sans perdre de vitesse.',
      };
    }
    return {
      id: 'ris-max',
      severity: 'alerte',
      topic: jibFurl < 0.5 ? 'genois' : 'gv',
      message:
        jibFurl < 0.5
          ? `Encore ${deg}° de gîte ${reef >= MAIN_LOWERED ? 'GV affalée' : 'au 3e ris'} : enroule une partie du génois (touche D).`
          : reef >= MAIN_LOWERED
            ? `Encore ${deg}° de gîte : choque le génois dans les rafales (touche Z).`
            : `Encore ${deg}° de gîte : choque la grand-voile dans les rafales, ou affale-la (touche P).`,
    };
  }
  if (reef >= MAIN_LOWERED && heelAvg < SHAKE_OUT_HEEL) {
    return {
      id: 'gv-rehisser',
      severity: 'conseil',
      topic: 'gv',
      message: 'La grand-voile est affalée : tu avances au génois seul. Touche M pour la rehisser (au 3e ris d\'abord si le vent est fort).',
    };
  }
  if (reef > 0 && heelAvg < SHAKE_OUT_HEEL && windSpeed < SHAKE_OUT_WIND) {
    return {
      id: 'ris-larguer',
      severity: 'conseil',
      topic: 'gv',
      message: 'Le vent a molli et le bateau gîte peu : tu peux larguer un ris (touche M) pour retrouver de la puissance.',
    };
  }
  return null;
}
