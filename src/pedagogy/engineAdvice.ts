/** Conseils de MOTEUR : que faire une fois les voiles affalées. Voiles hautes, il laisse parler les autres (`inner`). */
import type { Advice, Pedagogy, PedagogySnapshot } from '@/contracts';
import { allSailsDown } from '@/contracts';

export class EngineAdvisor implements Pedagogy {
  constructor(private readonly inner: Pedagogy) {}

  evaluate(s: PedagogySnapshot): Advice[] {
    const base = this.inner.evaluate(s);
    const advice = engineAdvice(s);
    return advice ? [...base, advice] : base;
  }
}

const make = (id: string, message: string): Advice => ({ id, severity: 'conseil', topic: 'moteur', message });

/** Le conseil du moment (fonction pure, testée). */
export function engineAdvice(s: Pick<PedagogySnapshot, 'controls'>): Advice | null {
  const engine = s.controls.engine;
  if (engine?.on) {
    if (engine.throttle !== 0) return null;
    return make('moteur-point-mort', 'Moteur au point mort : flèche ↑ pour la marche avant, ↓ pour la marche arrière.');
  }
  if (!allSailsDown(s.controls.sails)) return null;
  return make('moteur-demarrer', 'Toutes les voiles sont affalées : démarre le moteur (touche G), ou rehisse la GV (M) et déroule le génois (E).');
}
