/**
 * Conseils de SPI : quand l'envoyer, comment régler l'écoute et le tangon, quand
 * l'affaler. Spi en l'air, ils remplacent les conseils de ris (`inner`) : trop de
 * gîte sous spi se règle d'abord en abattant ou en affalant le spi.
 */
import type { Advice, Pedagogy, PedagogySnapshot } from '@/contracts';
import { allSailsDown } from '@/sim/sailStowing';
import { degToRad, kmhToMs } from '@/core/units';
import { spinnakerActions } from '@/physics/spinnaker';

/** Vent réel (moyen) au-delà duquel on conseille d'affaler : au largue, le bateau part au lof vers 45 km/h. */
const DROP_WIND = kmhToMs(38);
/** Plage où l'on propose d'envoyer le spi à un débutant. */
const HOIST_WIND = { min: kmhToMs(6), max: kmhToMs(30) };
const HOIST_ANGLE = degToRad(125);
const HEEL_LIMIT = degToRad(25);
const TAU = 3;

export class SpinnakerAdvisor implements Pedagogy {
  private wind = 0;
  private heel = 0;
  private last: number | null = null;

  constructor(private readonly inner: Pedagogy) {}

  evaluate(s: PedagogySnapshot): Advice[] {
    const base = this.inner.evaluate(s);
    const dt = this.last === null || s.simTime < this.last ? Infinity : s.simTime - this.last;
    this.last = s.simTime;
    const k = 1 - Math.exp(-dt / TAU);
    this.wind += (s.wind.speed - this.wind) * k;
    this.heel += (Math.abs(s.boat.heel) - this.heel) * k;
    const advice = spinnakerAdvice(s, this.wind, this.heel);
    if (!s.controls.sails.spinnaker?.up) return advice && !base.some((a) => a.severity === 'alerte') ? [...base, advice] : base;
    const others = base.filter((a) => !a.id.startsWith('ris-') && a.id !== 'gv-rehisser');
    return advice ? [...others, advice] : others;
  }
}

const make = (id: string, severity: Advice['severity'], message: string, detail?: string): Advice => ({ id, severity, topic: 'spi', message, ...(detail ? { detail } : {}) });

/** Le conseil le plus utile du moment (fonction pure, testée). */
export function spinnakerAdvice(s: Pick<PedagogySnapshot, 'telemetry' | 'controls' | 'boat'>, wind: number, heel: number): Advice | null {
  const t = s.telemetry.spinnaker;
  if (!s.controls.sails.spinnaker?.up) {
    // Voiles affalées ou moteur en marche : ce n'est pas le moment.
    if (s.controls.engine?.on || allSailsDown(s.controls.sails)) return null;
    if (t || Math.abs(s.telemetry.trueWindAngle) < HOIST_ANGLE || wind < HOIST_WIND.min || wind > HOIST_WIND.max) return null;
    return make('spi-envoyer', 'conseil', 'Tu es au portant et le vent est maniable : tu peux envoyer le spi (touche F).');
  }
  if (s.boat.spinnaker?.torn) return make('spi-dechire', 'alerte', 'Le spi est déchiré, il ne pousse plus : affale-le (touche F) pour retrouver le génois.');
  if (wind > DROP_WIND) {
    return make('spi-vent-fort', 'alerte', 'Trop de vent pour le spi : affale-le (touche F), le bateau risque de partir au lof.',
      'Dans le vent fort, le spi couche le bateau. Le safran sort de l’eau, il ne tient plus le cap, et le bateau remonte tout seul face au vent : c’est le départ au lof.');
  }
  if (!t || (s.boat.spinnaker?.hoist ?? 0) < 1) return make('spi-monte', 'info', 'L’équipage envoie le spi, puis enroule le génois.');
  if (t.tooClose) return make('spi-trop-pres', 'alerte', 'Trop près du vent pour le spi : abats (éloigne-toi du vent), ou affale-le (touche F).');
  if (heel > HEEL_LIMIT) return make('spi-gite', 'alerte', 'Le spi couche le bateau : abats un peu, ou affale-le (touche F).');
  const a = spinnakerActions(t);
  if (t.collapsed && a.sheet === 'border') return make('spi-degonfle', 'alerte', 'Le spi s’est dégonflé : borde l’écoute (touche S) jusqu’à ce qu’il se regonfle.');
  if (a.sheet === 'border') return make('spi-border', 'conseil', 'Le bord du spi se replie : borde un peu l’écoute (touche S).');
  if (a.guy === 'reculer') return make('spi-tangon-reculer', 'conseil', 'Tangon trop en avant : recule-le (touche D) pour le mettre perpendiculaire au vent apparent.');
  if (a.guy === 'avancer') return make('spi-tangon-avancer', 'conseil', 'Tangon trop en arrière : avance-le (touche E) pour le mettre perpendiculaire au vent apparent.');
  if (a.sheet === 'choquer') return make('spi-choquer', 'conseil', 'Spi trop bordé : choque l’écoute (touche Z) jusqu’à ce que son bord au vent commence à se replier.');
  return make('spi-regle', 'info', 'Spi bien réglé.');
}
