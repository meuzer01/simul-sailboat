/**
 * Plan du parcours de régate, vu de dessus (SVG), avec un petit bateau animé qui
 * fait le tour : départ vers l'ouest sur la ligne qui va de la bouée Sud au
 * bateau comité, bouées Ouest, Nord puis Est laissées à l'extérieur (sens des
 * aiguilles d'une montre), arrivée sur la même ligne, toujours vers l'ouest.
 *
 * Type « portes » : pas de route dessinée (l'ordre est libre), mais les deux portes
 * avec leur nom et une flèche dans le sens de passage.
 * Type « brume » : le tour classique, à l'envers.
 * Type « ponts » : un drapeau et un nom à chaque place d'amarrage imposée.
 */
import type { Vec2 } from '@/core/frame';
import { LAKE_RINGS } from '@/world/data/lakeOutline';
import { LINE_CENTRE, REGATTA_COURSE } from '@/regatta/course';
import { degToRad } from '@/core/units';
import { GATES, courseFor, courseWords, towards, type CourseId, type Gate } from '@/regatta/gates';
import { RACE_PIERS } from '@/regatta/piers';
import { fromName } from '@/ui/wind/windFormat';

/** Rayon (m) du contournement dessiné autour des bouées (agrandi pour être lisible sur le plan). */
const ROUND_R = 130;
const MARGIN = 420;
/** Longueur dessinée de la ligne (m) : grossie (50 m réels), sinon elle disparaît sous la bouée à cette échelle. */
const PLAN_LINE = 240;
/** Ordonnée du plan où le trajet coupe la ligne dessinée (milieu de la ligne grossie). */
const crossY = (): number => REGATTA_COURSE.lineB.y - PLAN_LINE / 2;
/** Bout sud de la ligne dessinée (bateau comité sur le plan). */
const planLineEnd = (): Vec2 => ({ x: REGATTA_COURSE.lineB.x, y: REGATTA_COURSE.lineB.y - PLAN_LINE });

const f = (n: number): string => n.toFixed(0);
/** Monde (y Nord) → SVG (y vers le bas). */
const pt = (p: Vec2): string => `${f(p.x)},${f(-p.y)}`;

/** Trajet type du bateau, en repère monde. */
export function coursePath(course: CourseId = 'classique'): Vec2[] {
  const c = REGATTA_COURSE;
  const pts: Vec2[] = [
    { x: LINE_CENTRE.x + 170, y: crossY() - 15 },
    { x: LINE_CENTRE.x - 90, y: crossY() - 15 },
  ];
  for (const m of c.marks) {
    const a0 = Math.atan2(m.outward.y, m.outward.x);
    // Sens horaire = angle mathématique décroissant.
    for (const da of [80, 40, 0, -40, -80]) {
      const a = a0 + (da * Math.PI) / 180;
      pts.push({ x: m.position.x + ROUND_R * Math.cos(a), y: m.position.y + ROUND_R * Math.sin(a) });
    }
  }
  // Retour : à l'est de la ligne, puis on la franchit vers l'ouest (bouée Sud à l'extérieur).
  pts.push(
    { x: LINE_CENTRE.x + 120, y: crossY() + 15 },
    { x: LINE_CENTRE.x - 70, y: crossY() + 15 },
  );
  return courseFor(course).turn === 1 ? pts : pts.reverse();
}

/** Vent dessiné sur le plan : direction d'où il vient (°) et force (km/h). */
export interface PlanWind {
  dirDeg: number;
  forceKmh: number;
}

/** Porte sur le plan (grossie, comme la ligne) : deux bouées, trait jaune, flèche de sens et nom. */
function planGate(g: Gate): string {
  const h = PLAN_LINE / 2;
  const tri = (x: number): string => `<path class="cp-gatebuoy" d="M${x},-60 l55,98 h-110 Z" transform="rotate(${-g.headingDeg} ${x} 0)"/>`;
  // Repère local : x le long de la porte, haut = sens de passage. Nom à côté, vers le milieu du plan (jamais coupé au bord).
  const lx = g.centre.x + (g.centre.x < LINE_CENTRE.x ? 560 : -560);
  const ly = g.centre.y;
  return `<g class="cp-gate"><g transform="translate(${pt(g.centre)}) rotate(${g.headingDeg})">` +
    `<line x1="${-h}" y1="0" x2="${h}" y2="0"/><path class="cp-gatearrow" d="M0,-250 l95,130 h-55 v270 h-80 v-270 h-55 Z"/>${tri(-h)}${tri(h)}</g>` +
    `<text x="${f(lx)}" y="${f(-ly)}">Porte ${g.name}</text></g>`;
}

/** Contour du lac, en chemin SVG. */
const lakePath = (): string =>
  LAKE_RINGS.map((r) => {
    let d = '';
    for (let i = 0; i < r.length; i += 2) d += `${i ? 'L' : 'M'}${f(r[i]!)},${f(-r[i + 1]!)}`;
    return `${d}Z`;
  }).join('');

/** Flèche et texte du vent, posés au point donné (repère SVG). */
const planWindSvg = (wind: PlanWind, x: number, y: number): string => `<g class="cp-wind" transform="translate(${f(x)} ${f(y)})">
    <g transform="rotate(${f(wind.dirDeg)} 0 115)"><line x1="0" y1="-40" x2="0" y2="200"/><path d="M-60,170 L0,270 L60,170 Z"/></g>
    <text x="0" y="-130">Vent ${fromName(degToRad(wind.dirDeg))}</text><text x="0" y="400">${f(wind.forceKmh)} km/h</text>
  </g>`;

/** Tour des ponts : pas de route (ordre libre), les quatre places à prendre. */
function piersPlanSvg(wind: PlanWind): string {
  const all = RACE_PIERS.map((p) => p.berth.position);
  const minX = Math.min(...all.map((p) => p.x)) - 900;
  const maxX = Math.max(...all.map((p) => p.x)) + 1500;
  const minY = Math.min(...all.map((p) => p.y)) - 450;
  const maxY = Math.max(...all.map((p) => p.y)) + 450;
  const flags = RACE_PIERS.map(({ berth, name }) =>
    `<g class="cp-pier" transform="translate(${pt(berth.position)})"><circle r="45"/><path d="M-12,0 V-300 L230,-215 L12,-130 V0 Z"/>` +
    `<text x="270" y="-110">${berth.id} ${name}</text></g>`).join('');
  return `<svg class="course-plan" viewBox="${f(minX)} ${f(-maxY)} ${f(maxX - minX)} ${f(maxY - minY)}" role="img" aria-label="Plan du parcours : places ${RACE_PIERS.map((p) => `${p.berth.id} (${p.name})`).join(', ')}, dans l'ordre voulu">
  <rect class="cp-land" x="${f(minX)}" y="${f(-maxY)}" width="${f(maxX - minX)}" height="${f(maxY - minY)}"/>
  <path class="cp-water" d="${lakePath()}" fill-rule="evenodd"/>
  ${flags}
  ${planWindSvg(wind, maxX - 400, -maxY + 300)}
</svg>`;
}

export function coursePlanSvg(wind: PlanWind = { dirDeg: 0, forceKmh: 30 }, course: CourseId = 'classique'): string {
  if (course === 'ponts') return piersPlanSvg(wind);
  const portes = course === 'portes';
  const c = REGATTA_COURSE;
  const all = [planLineEnd(), c.lineB, c.startMark.position, ...(portes ? GATES.map((g) => g.centre) : c.marks.map((m) => m.position))];
  const minX = Math.min(...all.map((p) => p.x)) - MARGIN;
  const maxX = Math.max(...all.map((p) => p.x)) + MARGIN;
  const minY = Math.min(...all.map((p) => p.y)) - MARGIN;
  const maxY = Math.max(...all.map((p) => p.y)) + MARGIN;

  const path = coursePath(course);
  const d = path.map((p, i) => `${i ? 'L' : 'M'}${pt(p)}`).join('');
  // Flèches de sens au milieu des grands bords (mêmes rangs dans les deux sens : la liste est symétrique).
  const arrows: string[] = [];
  const legs: [number, number][] = [[1, 2], [6, 7], [11, 12], [16, 17]];
  for (const [i, j] of legs) {
    const a = path[i]!;
    const b = path[j]!;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ang = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
    arrows.push(`<path class="cp-arrow" d="M-70,-55 L70,0 L-70,55 Z" transform="translate(${pt(mid)}) rotate(${ang.toFixed(1)})"/>`);
  }

  const marks = courseFor(course).marks
    .map((m, i) => {
      const lx = m.position.x + m.outward.x * 330;
      const ly = m.position.y + m.outward.y * 330;
      return `<g class="cp-mark"><path d="M${f(m.position.x)},${f(-m.position.y - 100)} l90,160 h-180 Z"/>` +
        `<text x="${f(lx)}" y="${f(-ly)}">${i + 1}. ${m.name}</text></g>`;
    })
    .join('');
  const s0 = c.startMark.position;
  const startMark = `<g class="cp-mark"><path d="M${f(s0.x)},${f(-s0.y - 100)} l90,160 h-180 Z"/>` +
    `<text x="${f(s0.x - 140)}" y="${f(-s0.y - 30)}" class="cp-end">Sud</text></g>`;
  const e = planLineEnd();
  const committee = `<g class="cp-committee"><ellipse cx="${f(e.x)}" cy="${f(-e.y + 45)}" rx="32" ry="70"/>` +
    `<text x="${f(e.x - 70)}" y="${f(-e.y + 60)}" class="cp-end">comité</text></g>`;

  const w = maxX - minX;
  const h = maxY - minY;
  const windX = maxX - 330;
  const windY = -maxY + 260;
  return `<svg class="course-plan" viewBox="${f(minX)} ${f(-maxY)} ${f(w)} ${f(h)}" role="img" aria-label="${portes ? `Plan du parcours : ${GATES.map((g) => `porte ${g.name} ${towards(g.headingDeg)}`).join(', ')}, dans l'ordre voulu` : `Plan du parcours : tour des trois bouées ${courseWords(course).turn}`}">
  <rect class="cp-land" x="${f(minX)}" y="${f(-maxY)}" width="${f(w)}" height="${f(h)}"/>
  <path class="cp-water" d="${lakePath()}" fill-rule="evenodd"/>
  ${portes ? '' : `<path class="cp-route" d="${d}"/>${arrows.join('')}`}
  <line class="cp-line" x1="${f(e.x)}" y1="${f(-e.y)}" x2="${f(c.lineB.x)}" y2="${f(-c.lineB.y)}"/>
  <text class="cp-linelabel" x="${f(c.lineB.x + 90)}" y="${f(-crossY() + 110)}">Départ / Arrivée</text>
  <text class="cp-port" x="${f(c.lineB.x + 90)}" y="${f(-e.y + 230)}">↓ port de Mesnil</text>
  ${committee}
  ${startMark}
  ${portes ? '' : marks}
  ${portes ? `${GATES.map(planGate).join('')}<path class="cp-startarrow" d="M-250,0 l130,-80 v45 h270 v70 h-270 v45 Z" transform="translate(${f(c.lineB.x)} ${f(-crossY())})"/>` : ''}
  ${planWindSvg(wind, windX, windY)}
  ${portes ? '' : `<g class="cp-boat"><path d="M120,0 L-70,-50 L-70,50 Z"/>
    <animateMotion dur="14s" repeatCount="indefinite" rotate="auto" path="${d}"/>
  </g>`}
</svg>`;
}
