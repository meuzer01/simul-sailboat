/**
 * CARTE DE COURSE à télécharger (demande de fab) : grande image JPG du plan
 * d'eau de la régate, pour préparer son plan de course avant de partir.
 *
 * On y trouve le lac (rives, îles, zones interdites, bateaux de pêche au
 * mouillage), la ligne de départ/arrivée, les bouées et le tour à faire, une
 * rose des vents avec le vent de la semaine (direction et force moyenne), une
 * échelle, et le tableau des bords : longueur, cap et allure de chacun.
 *
 * Course « brume » (fab : « au joueur de faire ses calculs ») : pas de tableau, et l'échelle
 * et le quadrillage sont en milles marins, comme le compteur du bateau.
 */
import type { Vec2 } from '@/core/frame';
import { degToRad, kmhToMs } from '@/core/units';
import { POINT_OF_SAIL_LABEL, pointOfSailFromTwa } from '@/contracts';
import { LINE_CENTRE, REGATTA_COURSE } from '@/regatta/course';
import { GATES, courseFor, courseWords, type CourseId } from '@/regatta/gates';
import { RACE_PIERS } from '@/regatta/piers';
import { LANDMARKS } from '@/world/features';
import type { ForetOrientLake } from '@/world/foretOrientLake';
import { beaufort, beaufortLabel, fromName } from '@/ui/wind/windFormat';
import { coursePath, type PlanWind } from './coursePlan';

/** Largeur de l'image (px). */
const WIDTH = 3000;
const HEADER = 230;
const FOOTER = 70;
/** Marge autour du parcours (m). */
const MARGIN = 900;

export interface CourseLeg {
  from: string;
  to: string;
  /** Longueur (m), en ligne droite. */
  length: number;
  /** Cap à suivre (°, 0 = Nord). */
  bearing: number;
  /** Angle entre le cap et le vent (°, 0-180). */
  twa: number;
  /** Allure du bord, en clair. */
  allure: string;
}

const norm360 = (a: number): number => ((a % 360) + 360) % 360;

/** Bords du parcours (ligne → Ouest → Nord → Est → ligne, ou l'inverse) avec leur allure pour ce vent. */
export function courseLegs(windFromDeg: number, course: CourseId = 'classique'): CourseLeg[] {
  const pts: { name: string; p: Vec2 }[] = [
    { name: 'Départ', p: LINE_CENTRE },
    ...courseFor(course).marks.map((m) => ({ name: `Bouée ${m.name}`, p: m.position })),
    { name: 'Arrivée', p: LINE_CENTRE },
  ];
  return legsAlong(pts, windFromDeg);
}

/** Type « portes », ordre libre : tous les bords possibles, dans les deux sens. */
export function gateLegs(windFromDeg: number): CourseLeg[] {
  const line = (name: string): { name: string; p: Vec2 } => ({ name, p: LINE_CENTRE });
  const gates = GATES.map((g) => ({ name: `Porte ${g.name}`, p: g.centre }));
  return [
    ...gates.flatMap((g) => legsAlong([line('Départ'), g], windFromDeg)),
    ...gates.flatMap((a) => gates.filter((b) => b !== a).flatMap((b) => legsAlong([a, b], windFromDeg))),
    ...gates.flatMap((g) => legsAlong([g, line('Arrivée')], windFromDeg)),
  ];
}

/** Tour des ponts, ordre libre : les six trajets entre deux places, dans les deux sens. */
export function pierLegs(windFromDeg: number): CourseLeg[] {
  const pts = RACE_PIERS.map((p) => ({ name: `${p.berth.id} ${p.name}`, p: p.berth.position }));
  return pts.flatMap((a, i) => pts.slice(i + 1).flatMap((b) => legsAlong([a, b, a], windFromDeg)));
}

function legsAlong(pts: { name: string; p: Vec2 }[], windFromDeg: number): CourseLeg[] {
  const legs: CourseLeg[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dx = b.p.x - a.p.x;
    const dy = b.p.y - a.p.y;
    const bearing = norm360((Math.atan2(dx, dy) * 180) / Math.PI);
    const d = norm360(bearing - windFromDeg);
    const twa = d > 180 ? 360 - d : d;
    const pos = pointOfSailFromTwa(degToRad(twa));
    const allure = pos === 'vent-debout' ? 'Vent debout : louvoyer (tirer des bords au près)' : POINT_OF_SAIL_LABEL[pos];
    legs.push({ from: a.name, to: b.name, length: Math.hypot(dx, dy), bearing, twa, allure });
  }
  return legs;
}

export interface CourseMapInfo {
  wind: PlanWind;
  /** « Course 3/8 · semaine du 28 décembre au 4 janvier » */
  subtitle: string;
  /** Type de régate (classique par défaut). */
  course?: CourseId;
  logo?: HTMLImageElement | null;
  fishing?: readonly { position: Vec2 }[];
}

/** Dessine la carte sur un canvas (navigateur). */
export function drawCourseMap(lake: ForetOrientLake, info: CourseMapInfo): HTMLCanvasElement {
  const c = REGATTA_COURSE;
  const course = info.course ?? 'classique';
  const portes = course === 'portes';
  const ponts = course === 'ponts';
  const marks = courseFor(course).marks;
  const words = courseWords(course);
  const port = LANDMARKS.find((l) => l.id === 'port')?.position ?? { x: 0, y: 0 };
  const pts = ponts ? RACE_PIERS.map((p) => p.berth.position) : [c.lineA, c.lineB, port, ...(portes ? GATES.map((g) => g.centre) : c.marks.map((m) => m.position))];
  const min = { x: Math.min(...pts.map((p) => p.x)) - MARGIN, y: Math.min(...pts.map((p) => p.y)) - MARGIN * 0.6 };
  const max = { x: Math.max(...pts.map((p) => p.x)) + MARGIN, y: Math.max(...pts.map((p) => p.y)) + MARGIN * 0.6 };
  const scale = WIDTH / (max.x - min.x);
  const mapH = Math.round((max.y - min.y) * scale);
  const H = HEADER + mapH + FOOTER;

  const cv = document.createElement('canvas');
  cv.width = WIDTH;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  const X = (p: Vec2): number => (p.x - min.x) * scale;
  const Y = (p: Vec2): number => HEADER + (max.y - p.y) * scale;
  const poly = (ring: readonly Vec2[]): void => {
    ring.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
    ctx.closePath();
  };
  const font = (px: number, weight = 400, family = 'system-ui, -apple-system, Segoe UI, sans-serif'): string => `${weight} ${px}px ${family}`;
  const label = (text: string, x: number, y: number, px: number, color = '#fff', align: CanvasTextAlign = 'left', weight = 700): void => {
    ctx.font = font(px, weight);
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.22;
    ctx.strokeStyle = 'rgba(8, 20, 28, 0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  // ------------------------------------------------------------ fond
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, HEADER, WIDTH, mapH);
  ctx.clip();
  ctx.fillStyle = '#4a6340';
  ctx.fillRect(0, HEADER, WIDTH, mapH);
  ctx.beginPath();
  for (const r of lake.rings) poly(r);
  ctx.fillStyle = '#3a7ca5';
  ctx.fill('evenodd');
  ctx.strokeStyle = 'rgba(235, 242, 245, 0.7)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Quadrillage de 500 m, ou d'un quart de mille en « brume » (repères pour estimer les distances)
  const brume = course === 'brume';
  const grid = brume ? 1852 / 4 : 500;
  ctx.strokeStyle = `rgba(255, 255, 255, ${brume ? 0.2 : 0.07})`;
  ctx.lineWidth = 2;
  for (let x = Math.ceil(min.x / grid) * grid; x < max.x; x += grid) {
    ctx.beginPath();
    ctx.moveTo(X({ x, y: 0 }), HEADER);
    ctx.lineTo(X({ x, y: 0 }), HEADER + mapH);
    ctx.stroke();
  }
  for (let y = Math.ceil(min.y / grid) * grid; y < max.y; y += grid) {
    ctx.beginPath();
    ctx.moveTo(0, Y({ x: 0, y }));
    ctx.lineTo(WIDTH, Y({ x: 0, y }));
    ctx.stroke();
  }

  // Zones réglementées
  const zoneStyle = {
    reserve: ['rgba(230, 80, 60, 0.35)', 'rgba(255, 130, 100, 0.95)', 'Réserve : interdit'],
    baignade: ['rgba(255, 210, 60, 0.4)', 'rgba(255, 225, 100, 0.95)', 'Baignade : interdit'],
    port: ['rgba(210, 220, 230, 0.25)', 'rgba(230, 236, 242, 0.8)', 'Port'],
  } as const;
  for (const z of lake.zones) {
    const [fill, stroke, name] = zoneStyle[z.kind];
    ctx.beginPath();
    poly(z.polygon);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.setLineDash(z.kind === 'port' ? [] : [14, 9]);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);
    if (z.kind === 'reserve') {
      const cx = z.polygon.reduce((s, p) => s + p.x, 0) / z.polygon.length;
      const cy = z.polygon.reduce((s, p) => s + p.y, 0) / z.polygon.length;
      label(name, X({ x: cx, y: cy }), Y({ x: cx, y: cy }), 30, '#fff', 'center', 600);
    }
  }

  // Bateaux de pêche au mouillage (obstacles)
  for (const f of info.fishing ?? []) {
    ctx.beginPath();
    ctx.arc(X(f.position), Y(f.position), 9, 0, Math.PI * 2);
    ctx.fillStyle = '#ffb347';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15, 25, 30, 0.8)';
    ctx.stroke();
  }

  // Port
  if (!ponts) label('⚓ Port de Mesnil-Saint-Père', X(port) + 30, Y(port) + 10, 40, '#f2f6f8', 'left', 600);

  // ------------------------------------------------------------ parcours
  const route = portes || ponts ? [] : coursePath(course); // portes et ponts : ordre libre, pas de route imposée
  ctx.beginPath();
  route.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.95)';
  ctx.lineWidth = 9;
  ctx.setLineDash([34, 22]);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.setLineDash([]);
  // Flèches de sens au milieu des grands bords
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1]!;
    const b = route[i]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 400) continue;
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const ang = Math.atan2(-(b.y - a.y), b.x - a.x);
    ctx.save();
    ctx.translate(X(m), Y(m));
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(-22, -22);
    ctx.lineTo(-22, 22);
    ctx.closePath();
    ctx.fillStyle = '#ffd166';
    ctx.fill();
    ctx.restore();
  }

  if (!ponts) {
  // Ligne de départ / arrivée (50 m réels : épaissie pour rester visible)
  ctx.beginPath();
  ctx.moveTo(X(c.lineA), Y(c.lineA));
  ctx.lineTo(X(c.lineB), Y(c.lineB));
  ctx.strokeStyle = '#ff2a2a';
  ctx.lineWidth = 12;
  ctx.setLineDash([14, 8]);
  ctx.stroke();
  ctx.setLineDash([]);
  label(`Départ / Arrivée (franchir ${words.line})`, X(LINE_CENTRE) + (portes ? 75 : 60), Y(LINE_CENTRE), 40, '#ffb3b3', 'left', 700);
  // Comité
  ctx.beginPath();
  ctx.ellipse(X(c.committee.position), Y(c.committee.position) + 14, 9, 18, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e8e0cc';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#0d1b26';
  ctx.stroke();
  label('comité', X(c.committee.position) - 30, Y(c.committee.position) + 40, 32, '#fff', 'right', 600);
  }

  // Bouées
  const buoy = (p: Vec2, name: string, dx: number, dy: number): void => {
    const x = X(p);
    const y = Y(p);
    ctx.beginPath();
    ctx.moveTo(x, y - 30);
    ctx.lineTo(x + 27, y + 18);
    ctx.lineTo(x - 27, y + 18);
    ctx.closePath();
    ctx.fillStyle = '#ff2f8e';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    label(name, x + dx, y + dy, 50, '#fff', dx < 0 ? 'right' : 'left', 800);
  };
  if (!ponts) buoy(c.startMark.position, 'Sud', -45, portes ? -62 : -10);
  if (portes) {
    // Sens de la ligne de départ / arrivée (vers l'ouest)
    ctx.beginPath();
    for (const [ax, ay] of [[-110, 0], [-56, -40], [-56, -15], [50, -15], [50, 15], [-56, 15], [-56, 40]] as const) ctx.lineTo(X(LINE_CENTRE) + ax, Y(LINE_CENTRE) + ay);
    ctx.closePath();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#0d1b26';
    ctx.stroke();
    for (const g of GATES) {
      const x = X(g.centre);
      const y = Y(g.centre);
      const h = Math.max(48, 25 * scale); // porte grossie pour rester lisible
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(degToRad(g.headingDeg));
      ctx.beginPath();
      ctx.moveTo(-h, 0);
      ctx.lineTo(h, 0);
      ctx.strokeStyle = '#ffd400';
      ctx.lineWidth = 12;
      ctx.setLineDash([14, 8]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Flèche dans le sens de passage
      ctx.beginPath();
      for (const [ax, ay] of [[0, -110], [40, -56], [15, -56], [15, 66], [-15, 66], [-15, -56], [-40, -56]] as const) ctx.lineTo(ax, ay);
      ctx.closePath();
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#0d1b26';
      ctx.stroke();
      for (const sx of [-h, h]) {
        ctx.beginPath();
        ctx.arc(sx, 0, 17, 0, Math.PI * 2);
        ctx.fillStyle = '#ff2f8e';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
      ctx.restore();
      label(`Porte ${g.name}`, x + 135, y, 50, '#ffe680', 'left', 800);
    }
  } else if (ponts) {
    for (const { berth, name } of RACE_PIERS) {
      const x = X(berth.position);
      const y = Y(berth.position);
      ctx.beginPath();
      for (const [ax, ay] of [[-5, 0], [-5, -120], [80, -88], [5, -56], [5, 0]] as const) ctx.lineTo(x + ax, y + ay);
      ctx.closePath();
      ctx.fillStyle = '#ffd400';
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#0d1b26';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.fill();
      ctx.stroke();
      label(`${berth.id} ${name}`, x + 100, y - 60, 54, '#ffe680', 'left', 800);
    }
  } else marks.forEach((m, i) => buoy(m.position, `${i + 1}. ${m.name}`, m.outward.x < 0 ? -55 : 55, m.outward.y > 0.6 ? -60 : 10));
  ctx.restore();

  // ------------------------------------------------------------ rose des vents + vent
  const R = 230;
  const cx = WIDTH - R - 200;
  // Portes : rose en bas à droite (à terre), le haut de la carte est pris par les portes.
  const cy = portes ? HEADER + mapH - R - 340 : HEADER + R + 110;
  ctx.beginPath();
  ctx.arc(cx, cy, R + 60, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 25, 35, 0.82)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.stroke();
  for (let d = 0; d < 360; d += 10) {
    const a = degToRad(d);
    const long = d % 90 === 0 ? 34 : d % 30 === 0 ? 22 : 12;
    ctx.beginPath();
    ctx.moveTo(cx + Math.sin(a) * R, cy - Math.cos(a) * R);
    ctx.lineTo(cx + Math.sin(a) * (R - long), cy - Math.cos(a) * (R - long));
    ctx.lineWidth = d % 90 === 0 ? 5 : 2.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.stroke();
  }
  // Étoile à 8 branches
  for (let k = 0; k < 8; k++) {
    const a = degToRad(k * 45);
    const len = k % 2 === 0 ? R - 50 : R - 110;
    const w = k % 2 === 0 ? 26 : 16;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
      ctx.lineTo(cx + Math.sin(a + (side * Math.PI) / 2) * w, cy - Math.cos(a + (side * Math.PI) / 2) * w);
      ctx.closePath();
      ctx.fillStyle = side < 0 ? 'rgba(230, 236, 242, 0.9)' : 'rgba(120, 140, 155, 0.9)';
      ctx.fill();
    }
  }
  const cards: [string, number][] = [['N', 0], ['E', 90], ['S', 180], ['O', 270], ['NE', 45], ['SE', 135], ['SO', 225], ['NO', 315]];
  for (const [t, d] of cards) {
    const a = degToRad(d);
    const big = t.length === 1;
    label(t, cx + Math.sin(a) * (R + 32), cy - Math.cos(a) * (R + 32), big ? 44 : 28, t === 'N' ? '#ffd166' : '#fff', 'center', big ? 800 : 600);
  }
  // Flèche du vent : traverse la rose, de la direction d'où il vient vers où il va
  const wa = degToRad(info.wind.dirDeg);
  const ux = Math.sin(wa);
  const uy = -Math.cos(wa);
  const tail = { x: cx + ux * (R - 20), y: cy + uy * (R - 20) };
  const head = { x: cx - ux * (R - 20), y: cy - uy * (R - 20) };
  ctx.beginPath();
  ctx.moveTo(tail.x, tail.y);
  ctx.lineTo(head.x + ux * 60, head.y + uy * 60);
  ctx.strokeStyle = '#5ec8ff';
  ctx.lineWidth = 22;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(head.x, head.y);
  ctx.lineTo(head.x + ux * 80 - uy * 46, head.y + uy * 80 + ux * 46);
  ctx.lineTo(head.x + ux * 80 + uy * 46, head.y + uy * 80 - ux * 46);
  ctx.closePath();
  ctx.fillStyle = '#5ec8ff';
  ctx.fill();
  const force = beaufort(kmhToMs(info.wind.forceKmh));
  const ty = cy + R + 110;
  label(`Vent ${fromName(wa)} (${String(Math.round(info.wind.dirDeg)).padStart(3, '0')}°)`, cx, ty, 50, '#9fdcff', 'center', 800);
  label(`${Math.round(info.wind.forceKmh)} km/h de moyenne · ${(info.wind.forceKmh / 1.852).toFixed(0)} nœuds`, cx, ty + 62, 40, '#fff', 'center', 600);
  label(`force ${force} Beaufort (${beaufortLabel(force)}), avec rafales`, cx, ty + 112, 34, '#dfe9ef', 'center', 500);

  // ------------------------------------------------------------ tableau des bords
  const bx = 50;
  let by = HEADER + mapH - 40; // haut du tableau : l'échelle se pose au-dessus
  if (!brume) {
    const legs = ponts ? pierLegs(info.wind.dirDeg) : portes ? gateLegs(info.wind.dirDeg) : courseLegs(info.wind.dirDeg, course);
    const rowH = 58;
    const bw = portes || ponts ? 1430 : 1180;
    const bh = 110 + legs.length * rowH + 30;
    by = HEADER + mapH - bh - 40;
    ctx.fillStyle = 'rgba(10, 25, 35, 0.86)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 3;
    ctx.stroke();
    label(ponts ? 'Les bords possibles, au choix (ligne droite, terres non évitées)' : portes ? 'Les bords possibles, au choix (ligne droite)' : 'Les bords du parcours (ligne droite)', bx + 30, by + 50, 40, '#ffd166', 'left', 800);
    const cols = [bx + 30, bx + 440, bx + 590, bx + 720];
    ctx.globalAlpha = 0.8;
    ['Bord', 'Distance', 'Cap', 'Allure (avec ce vent)'].forEach((h, i) => label(h, cols[i]!, by + 100, 28, '#cfe3ee', 'left', 600));
    ctx.globalAlpha = 1;
    legs.forEach((l, i) => {
      const y = by + 100 + (i + 1) * rowH;
      label(`${l.from} → ${l.to.replace('Bouée ', '')}`, cols[0]!, y, 32, '#fff', 'left', 600);
      label(`${(l.length / 1000).toFixed(2).replace('.', ',')} km`, cols[1]!, y, 32, '#fff', 'left', 500);
      label(`${String(Math.round(l.bearing)).padStart(3, '0')}°`, cols[2]!, y, 32, '#fff', 'left', 500);
      label(l.allure, cols[3]!, y, 30, l.twa < 40 ? '#ffb38a' : '#a8f0c0', 'left', 600);
    });
  }

  // ------------------------------------------------------------ échelle
  // Tour des ponts : à droite du tableau, la place F2 est juste au-dessus.
  const sx = ponts ? bx + 1480 : bx;
  const sy = ponts ? HEADER + mapH - 80 : by - 50;
  const km = (brume ? 1852 : 1000) * scale;
  ctx.fillStyle = 'rgba(10, 25, 35, 0.75)';
  ctx.fillRect(sx - 10, sy - 40, km + (brume ? 330 : 200), 70);
  ctx.fillStyle = '#fff';
  ctx.fillRect(sx + 10, sy, km / 2, 12);
  ctx.fillStyle = '#1a2a33';
  ctx.fillRect(sx + 10 + km / 2, sy, km / 2, 12);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 3;
  ctx.strokeRect(sx + 10, sy, km, 12);
  label('0', sx + 10, sy - 18, 26, '#fff', 'center', 600);
  label(brume ? '½ mille' : '500 m', sx + 10 + km / 2, sy - 18, 26, '#fff', 'center', 600);
  label(brume ? '1 mille' : '1 km', sx + 10 + km, sy - 18, 26, '#fff', 'center', 600);
  label(brume ? 'quadrillage : ¼ mille' : 'quadrillage : 500 m', sx + km + 40, sy + 6, 24, '#dfe9ef', 'left', 500);

  // ------------------------------------------------------------ en-tête et pied
  ctx.fillStyle = '#0f2230';
  ctx.fillRect(0, 0, WIDTH, HEADER);
  let tx = 60;
  if (info.logo && info.logo.complete && info.logo.naturalWidth) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(40, 25, 180, 180, 24);
    ctx.clip();
    ctx.drawImage(info.logo, 40, 25, 180, 180);
    ctx.restore();
    tx = 260;
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  ctx.font = font(84, 700, 'Georgia, "Times New Roman", serif');
  ctx.fillText('The Frenchy Sailor Cup 2026', tx, 112);
  ctx.fillStyle = '#9fdcff';
  ctx.font = font(44, 500);
  ctx.fillText(`Carte de course · ${info.subtitle}`, tx, 178);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd166';
  ctx.font = font(40, 700);
  ctx.fillText(ponts ? 'Le tour des ponts : quatre places, dans l’ordre que vous voulez' : portes ? 'Trois portes, dans l’ordre que vous voulez' : `Tour des bouées ${words.turn}`, WIDTH - 60, 100);
  ctx.fillStyle = '#dfe9ef';
  ctx.font = font(34, 500);
  ctx.fillText(ponts ? 'Chrono du premier amarrage au dernier ; les places marquées sont les seules qui comptent' : portes ? 'Chaque porte se passe dans le sens de sa flèche, retour par la ligne de départ' : `${marks[0]!.name}, ${marks[1]!.name} puis ${marks[2]!.name}, laissées à l’extérieur du parcours (sur ${words.side})`, WIDTH - 60, 160);

  ctx.fillStyle = '#0f2230';
  ctx.fillRect(0, H - FOOTER, WIDTH, FOOTER);
  ctx.fillStyle = '#b9c8d2';
  ctx.font = font(28, 500);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Nord en haut · lac de la Forêt d’Orient · points orange : bateaux de pêche au mouillage (à éviter) · zones bordées de pointillés : navigation interdite', 50, H - FOOTER / 2);
  ctx.textAlign = 'right';
  ctx.fillText('simulboat.fmeuzeret.mmi-troyes.fr', WIDTH - 50, H - FOOTER / 2);
  return cv;
}

/** Charge le logo, dessine la carte et lance le téléchargement du JPG. */
export async function downloadCourseMap(lake: ForetOrientLake, info: Omit<CourseMapInfo, 'logo'> & { logoUrl?: string; fileName: string }): Promise<void> {
  let logo: HTMLImageElement | null = null;
  if (info.logoUrl) {
    logo = new Image();
    logo.src = info.logoUrl;
    try {
      await logo.decode();
    } catch {
      logo = null;
    }
  }
  const cv = drawCourseMap(lake, { ...info, logo });
  const blob = await new Promise<Blob | null>((res) => cv.toBlob(res, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Image impossible à créer.');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = info.fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
