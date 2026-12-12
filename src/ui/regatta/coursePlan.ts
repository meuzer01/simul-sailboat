/**
 * Plan du parcours de régate, vu de dessus (SVG), avec un petit bateau animé qui
 * fait le tour : départ vers le Nord, bouées Ouest, Nord, Est laissées à
 * l'extérieur (sens des aiguilles d'une montre), retour sur la ligne d'arrivée.
 */
import type { Vec2 } from '@/core/frame';
import { LAKE_RINGS } from '@/world/data/lakeOutline';
import { LINE_CENTRE, REGATTA_COURSE } from '@/regatta/course';

/** Rayon (m) du contournement dessiné autour des bouées (agrandi pour être lisible sur le plan). */
const ROUND_R = 130;
const MARGIN = 420;

const f = (n: number): string => n.toFixed(0);
/** Monde (y Nord) → SVG (y vers le bas). */
const pt = (p: Vec2): string => `${f(p.x)},${f(-p.y)}`;

/** Trajet type du bateau, en repère monde. */
export function coursePath(): Vec2[] {
  const c = REGATTA_COURSE;
  const pts: Vec2[] = [
    { x: LINE_CENTRE.x - 8, y: LINE_CENTRE.y - 110 },
    { x: LINE_CENTRE.x - 8, y: LINE_CENTRE.y + 80 },
  ];
  for (const m of c.marks) {
    const a0 = Math.atan2(m.outward.y, m.outward.x);
    // Sens horaire = angle mathématique décroissant.
    for (const da of [80, 40, 0, -40, -80]) {
      const a = a0 + (da * Math.PI) / 180;
      pts.push({ x: m.position.x + ROUND_R * Math.cos(a), y: m.position.y + ROUND_R * Math.sin(a) });
    }
  }
  pts.push({ x: LINE_CENTRE.x + 12, y: LINE_CENTRE.y + 80 }, { x: LINE_CENTRE.x + 12, y: LINE_CENTRE.y - 110 });
  return pts;
}

export function coursePlanSvg(): string {
  const c = REGATTA_COURSE;
  const all = [c.lineA, c.lineB, ...c.marks.map((m) => m.position)];
  const minX = Math.min(...all.map((p) => p.x)) - MARGIN;
  const maxX = Math.max(...all.map((p) => p.x)) + MARGIN;
  const minY = Math.min(...all.map((p) => p.y)) - MARGIN;
  const maxY = Math.max(...all.map((p) => p.y)) + MARGIN;

  const lake = LAKE_RINGS.map((r) => {
    let d = '';
    for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${f(r[i]!)},${f(-r[i + 1]!)}`;
    return `${d}Z`;
  }).join('');

  const path = coursePath();
  const d = path.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join('');
  // Flèches de sens au milieu des grands bords.
  const arrows: string[] = [];
  const legs: [number, number][] = [[1, 2], [6, 7], [11, 12], [16, 17]];
  for (const [i, j] of legs) {
    const a = path[i]!;
    const b = path[j]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    arrows.push(`<path class="cp-arrow" d="M-70,-55 L70,0 L-70,55 Z" transform="translate(${pt(mid)}) rotate(${ang.toFixed(1)})"/>`);
  }

  const marks = c.marks
    .map((m, i) => {
      const lx = m.position.x + m.outward.x * 330;
      const ly = m.position.y + m.outward.y * 330;
      return `<g class="cp-mark"><path d="M${f(m.position.x)},${f(-m.position.y - 100)} l90,160 h-180 Z"/>` +
        `<text x="${f(lx)}" y="${f(-ly)}">${i + 1}. ${m.name}</text></g>`;
    })
    .join('');

  const w = maxX - minX;
  const h = maxY - minY;
  const windX = maxX - 330;
  const windY = -maxY + 260;
  return `<svg class="course-plan" viewBox="${f(minX)} ${f(-maxY)} ${f(w)} ${f(h)}" role="img" aria-label="Plan du parcours : tour des trois bouées dans le sens des aiguilles d'une montre">
  <rect class="cp-land" x="${f(minX)}" y="${f(-maxY)}" width="${f(w)}" height="${f(h)}"/>
  <path class="cp-water" d="${lake}" fill-rule="evenodd"/>
  <path class="cp-route" d="${d}"/>
  ${arrows.join('')}
  <line class="cp-line" x1="${f(c.lineA.x - 25)}" y1="${f(-c.lineA.y)}" x2="${f(c.lineB.x + 25)}" y2="${f(-c.lineB.y)}"/>
  <text class="cp-linelabel" x="${f(LINE_CENTRE.x + 140)}" y="${f(-LINE_CENTRE.y + 20)}">Départ / Arrivée</text>
  <text class="cp-port" x="${f(LINE_CENTRE.x + 60)}" y="${f(-LINE_CENTRE.y + 300)}">↓ port de Mesnil</text>
  ${marks}
  <g class="cp-wind" transform="translate(${f(windX)} ${f(windY)})">
    <line x1="0" y1="-40" x2="0" y2="200"/><path d="M-60,170 L0,270 L60,170 Z"/>
    <text x="0" y="-130">Vent du Nord</text><text x="0" y="380">30 km/h</text>
  </g>
  <g class="cp-boat"><path d="M120,0 L-70,-50 L-70,50 Z"/>
    <animateMotion dur="14s" repeatCount="indefinite" rotate="auto" path="${d}"/>
  </g>
</svg>`;
}
