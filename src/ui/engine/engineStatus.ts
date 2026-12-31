/** État du moteur en quelques mots, partagé par l'ordinateur et le téléphone. */
import type { SimState } from '@/sim/state';
import { engineAllowed } from '@/regatta/piers';

export interface EngineStatus {
  text: string;
  tone: 'marche' | 'neutre' | '';
}

export function engineStatus(s: Readonly<SimState>): EngineStatus {
  if (!engineAllowed(s.regatta)) return { text: 'interdit en régate', tone: '' };
  const c = s.controls.engine;
  if (!c?.on) return { text: 'arrêté', tone: '' };
  if (!s.boat.engine?.running) return { text: 'il démarre…', tone: 'neutre' };
  if (c.throttle === 0) return { text: 'point mort', tone: 'neutre' };
  return { text: `${c.throttle > 0 ? 'avant' : 'arrière'} ${Math.max(1, Math.round(Math.abs(c.throttle) * 100))} %`, tone: 'marche' };
}
