/**
 * Portes de la régate de type « portes », dessinées comme la ligne de départ :
 * deux bouées roses, pointillés jaunes entre les deux, et, à plat sur l'eau, le nom
 * de la porte et de grandes flèches dans le SENS de passage. Une porte passée
 * devient verte. Visible seulement pendant une régate de ce type.
 */
import * as THREE from 'three';
import { Buoys3d } from '@/world/view/buoys3d';
import type { RegattaState } from '../regatta';
import { GATES, gateBuoys } from '../gates';
import { arrowTexture, dashedLine, waterPlate, wordTexture } from './waterMarking';

const TODO = { color: 0xffd400, stroke: 'rgba(150, 95, 0, 0.95)' };
const DONE = { color: 0x2ee66b, stroke: 'rgba(0, 95, 40, 0.95)' };
const TEXT_W = 40;
const TEXT_H = 18;
const ARROW_W = 11;
const ARROW_H = 24;

export class GatesView {
  readonly group = new THREE.Group();
  private readonly buoys = new Buoys3d(gateBuoys().map((position) => ({ position, kind: 'regate' })));
  private readonly arrows = { todo: arrowTexture(TODO.stroke), done: arrowTexture(DONE.stroke) };
  private readonly items = GATES.map((g) => {
    const words = { todo: wordTexture(`Porte ${g.name}`, TODO.stroke), done: wordTexture('Passée', DONE.stroke) };
    const line = dashedLine(g.a, g.b, TODO.color);
    const text = waterPlate(g.a, g.b, 14, TEXT_W, TEXT_H, words.todo);
    // Une flèche avant la porte (sous le nom) et deux qui la traversent, de part et d'autre du milieu.
    const marks = [waterPlate(g.a, g.b, 40, ARROW_W, ARROW_H, this.arrows.todo), waterPlate(g.a, g.b, -18, ARROW_W, ARROW_H, this.arrows.todo)];
    this.group.add(line, text, ...marks);
    return { words, line, text, marks, done: false };
  });

  constructor() {
    this.group.name = 'portes';
    this.group.visible = false;
    this.group.add(this.buoys.group);
  }

  update(r: Readonly<RegattaState> | null, time: number): void {
    this.group.visible = r?.course === 'portes';
    if (!r || !this.group.visible) return;
    this.buoys.update(time);
    this.items.forEach((it, i) => {
      const done = r.gatesDone[i] === true;
      if (done === it.done) return;
      it.done = done;
      it.line.material.color.setHex(done ? DONE.color : TODO.color);
      it.text.material.map = done ? it.words.done : it.words.todo;
      for (const m of it.marks) m.material.map = done ? this.arrows.done : this.arrows.todo;
    });
  }

  dispose(): void {
    this.buoys.dispose();
    this.group.removeFromParent();
  }
}
