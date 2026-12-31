/** Bandeau d'amarrage : guide l'approche d'une place, puis dit comment repartir. */
import './mooring.css';
import type { Berth, UiLayer } from '@/contracts';
import { allSailsDown, DOCK_WRECK_SPEED_KNOTS, MOOR_MAX_SPEED_KNOTS } from '@/contracts';
import { msToKnots } from '@/core/units';
import { engineAllowed, isRaceBerth } from '@/regatta/piers';
import type { SimState } from '@/sim/state';

/** Distance à laquelle le bandeau commence à guider (m). */
const GUIDE_RANGE = 30;
const fmt1 = (x: number): string => x.toFixed(1).replace('.', ',');

export interface MooringMessage {
  text: string;
  tone: 'approche' | 'vite' | 'amarre';
}

export function mooringMessage(s: Readonly<SimState>, berths: readonly Berth[]): MooringMessage | null {
  // Le tour des ponts est la seule course où l'on s'amarre.
  if (!engineAllowed(s.regatta) || s.wreck || s.stranded) return null;
  const m = s.mooring;
  if (m) {
    const gear = 'passez en marche avant ou arrière';
    const start = allSailsDown(s.controls.sails) ? 'démarrez le moteur' : 'rangez les voiles, démarrez le moteur';
    const how = s.controls.engine?.on ? gear : `${start}, puis ${gear}`;
    return { tone: 'amarre', text: `Amarré à la place ${m.berth.id} (${m.berth.place}). Pour repartir : ${how}.` };
  }
  let near: Berth | null = null;
  let best = GUIDE_RANGE;
  for (const b of berths) {
    // En course, on ne guide que vers les places imposées qui restent à faire.
    if (s.regatta && (!isRaceBerth(b.id) || s.regatta.piersDone.includes(b.id))) continue;
    const d = Math.hypot(b.position.x - s.boat.position.x, b.position.y - s.boat.position.y);
    if (d < best) {
      best = d;
      near = b;
    }
  }
  if (!near) return null;
  const knots = msToKnots(Math.hypot(s.boat.velocity.x, s.boat.velocity.y));
  if (knots > DOCK_WRECK_SPEED_KNOTS) {
    return { tone: 'vite', text: `Place ${near.id} : ${fmt1(knots)} nœuds, trop vite ! Au-delà de ${fmt1(DOCK_WRECK_SPEED_KNOTS)} nœud, un choc fait couler le voilier.` };
  }
  return { tone: 'approche', text: `Place ${near.id} : ${fmt1(knots)} nœud. Arrêtez-vous dans le cadre jaune, sous ${fmt1(MOOR_MAX_SPEED_KNOTS)} nœud, et le voilier s’amarre.` };
}

export class MooringUi implements UiLayer {
  private el: HTMLElement | null = null;
  private shown = '';

  constructor(private readonly berths: readonly Berth[]) {}

  attach(hudRoot: HTMLElement): void {
    this.el = document.createElement('div');
    this.el.className = 'mooring-banner';
    this.el.setAttribute('role', 'status');
    (hudRoot.parentElement ?? document.body).appendChild(this.el);
  }

  update(state: Readonly<SimState>): void {
    if (!this.el) return;
    const m = mooringMessage(state, this.berths);
    const key = m ? `${m.tone}|${m.text}` : '';
    if (key === this.shown) return;
    this.shown = key;
    if (m) {
      this.el.textContent = m.text;
      this.el.dataset.tone = m.tone;
    }
    this.el.classList.toggle('open', m !== null);
  }

  dispose(): void {
    this.el?.remove();
  }
}
