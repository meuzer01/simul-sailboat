import type { WorldQuery } from '@/contracts';
import type { Vec2 } from '@/core/frame';

/** BOUCHON : lac circulaire de 2 km de rayon, 5 m de fond partout. */
export class FlatLake implements WorldQuery {
  readonly radius = 2000;
  readonly bounds = { min: { x: -2000, y: -2000 }, max: { x: 2000, y: 2000 } };
  readonly spawn = { position: { x: 0, y: -200 }, heading: Math.PI / 2, label: 'Départ (provisoire)' };

  depthAt(p: Vec2): number {
    return Math.hypot(p.x, p.y) < this.radius ? 5 : -1;
  }

  isNavigable(p: Vec2, draft: number): boolean {
    return this.depthAt(p) > draft;
  }
}
