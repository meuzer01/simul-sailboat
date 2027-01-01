/**
 * APPLICATION TÉLÉPHONE « PILOTE » (page /pilote, à part du jeu).
 * 1. On pointe le téléphone face au vent et on valide : direction du vent.
 * 2. On le pose à plat dans l'axe du bateau : le compas donne le cap, donc
 *    l'angle au vent, et l'écran montre l'allure, les voiles et les penons.
 * Essai sur ordinateur, avec un curseur à la place du compas : ?demo=1
 */
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './pilote.css';
import { POINT_OF_SAIL_LABEL, type PointOfSail, type SailId } from '@/contracts';
import { clamp, degToRad, msToKnots, radToDeg, wrapAngle2Pi, type Radians } from '@/core/units';
import { browserIsPhone } from '@/ui/mobile/phone';
import { adviseTrim, sheetLabel, type Advice, type TelltaleState, type WindForce } from './advice';
import { AlertWatch, SAFE_RUN, type Alert } from './alerts';
import { TopView, type BoatScene, type SailScene } from './boatView';
import { Compass, type CompassStart } from './compass';
import { Gps } from './gps';
import { schoolTrim, sheetsFromAdvice, VERDICT_LABEL, type SchoolTrim, type SheetId } from './school';
import { SheetPad } from './sheetPad';
import { SailCard } from './sailCard';
import { TrimKey } from './trimKey';
import { trackVisits } from './visits';

type Screen = 'computer' | 'start' | 'problem' | 'aim' | 'trim';
const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const app = el('app');
const turn = el<HTMLInputElement>('turn');
const banner = el('banner');
const compass = new Compass();
const gps = new Gps();
const watch = new AlertWatch();
const view = new TopView(el<HTMLCanvasElement>('view'));
const cards: Record<SailId, SailCard> = {
  main: new SailCard(el('card-main'), 'Grand-voile', false),
  jib: new SailCard(el('card-jib'), 'Génois', true),
};

const trimKey = new TrimKey(el('key'));

/** Sens du doigt le long de l'écran : layout() le change quand l'affichage est pivoté. */
let fingerAxis: (e: PointerEvent) => number = (e) => e.clientY;
const pad = (id: SheetId, title: string): SheetPad => new SheetPad(el(`pad-${id}`), title, (e) => fingerAxis(e));
const pads: Record<SheetId, SheetPad> = { jibPort: pad('jibPort', 'Génois bâbord'), main: pad('main', 'Grand-voile'), jibStarboard: pad('jibStarboard', 'Génois tribord') };
/** Mode école : c'est l'élève qui tient les écoutes. */
let school = false;

let screen: Screen = 'start';
/** Sans compas : le curseur donne l'angle au vent. */
let manual = false;
let windFrom: Radians = 0;
let force: WindForce = 'moyen';
let advice: Advice | undefined;
let alert: Alert = null;
/** Consigne affichée en haut du dessin jusqu'à cet instant (ms). */
let noticeUntil = 0;

/** Consigne par allure ; null = l'image des trois cas des penons (trimKey.ts). */
const TIPS: Record<PointOfSail, string | null> = {
  'vent-debout': 'Trop face au vent : les voiles battent. Abattez pour repartir.',
  pres: null,
  'bon-plein': null,
  travers: null,
  largue: 'Ouvrez les voiles. Si elles battent, bordez un peu.',
  'grand-largue': 'Voiles grandes ouvertes : elles poussent, les penons comptent moins.',
  'vent-arriere': 'Génois en ciseaux, de l’autre côté de la grand-voile.',
};

function show(next: Screen): void {
  screen = next;
  app.dataset.screen = next;
  layout();
}

/** Garde l'affichage dans l'axe du téléphone, même si celui-ci bascule en paysage à la gîte. */
function layout(): void {
  const angle = window.screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
  const turned = browserIsPhone() && Math.abs(angle) % 180 === 90 && innerWidth > innerHeight;
  const [w, h] = turned ? [innerHeight, innerWidth] : [innerWidth, innerHeight];
  app.style.width = `${w}px`;
  app.style.height = `${h}px`;
  app.style.transform = !turned ? '' : angle === 90 ? `translate(0, ${innerHeight}px) rotate(-90deg)` : `translate(${innerWidth}px, 0) rotate(90deg)`;
  fingerAxis = !turned ? (e) => e.clientY : angle === 90 ? (e) => e.clientX : (e) => -e.clientX;
  view.resize();
}

async function start(): Promise<void> {
  const button = el<HTMLButtonElement>('start');
  button.disabled = true;
  button.textContent = 'Recherche du compas…';
  void keepAwake();
  const result = await compass.start();
  button.disabled = false;
  button.textContent = 'Commencer';
  if (result === 'ok') {
    manual = false;
    gps.start();
    show('aim');
  } else problem(result);
}

function problem(reason: Exclude<CompassStart, 'ok'>): void {
  el('problemTitle').textContent = reason === 'refuse' ? 'Compas refusé' : 'Compas introuvable';
  el('problemText').textContent =
    reason === 'refuse'
      ? 'Sans le compas, l’application ne connaît pas le cap. Fermez cette page, rouvrez-la et acceptez l’accès aux mouvements et à l’orientation.'
      : 'Ce téléphone ou ce navigateur ne donne pas de cap. Essayez avec Safari sur iPhone ou Chrome sur Android.';
  show('problem');
}

function goManual(): void {
  manual = true;
  windFrom = 0;
  turn.hidden = false;
  showTrim('Tournez le bateau avec le curseur orange.');
}

function showTrim(notice: string): void {
  advice = undefined;
  watch.reset();
  setAlert(null);
  banner.textContent = notice;
  noticeUntil = performance.now() + 7000;
  show('trim');
}

/** L'écran ne doit pas s'éteindre à bord. Le verrou saute quand on quitte la page : on le reprend au retour. */
async function keepAwake(): Promise<void> {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* Refusé (batterie faible) ou absent : l'application marche quand même. */
  }
}

const SCENE_FACE_WIND: BoatScene = {
  twa: 0,
  awa: 0,
  sails: { main: { angle: 0, stall: 0, flapping: true, telltales: 'battent' }, jib: { angle: 0, stall: 0, flapping: true, telltales: 'battent' } },
};

function sceneOf(a: Advice, trim: SchoolTrim | null): BoatScene {
  const sail = (id: SailId): SailScene => {
    const s = trim ? trim[id] : a.sails[id];
    const backed = trim?.[id].verdict === 'contre';
    return { angle: s.angle, stall: s.stall, telltales: s.telltales, flapping: s.telltales === 'battent' && !backed, belly: trim?.[id].belly, backed };
  };
  return { twa: a.twa, awa: a.awa, sails: { main: sail('main'), jib: sail('jib') } };
}

/** Affiche ou retire le bandeau de danger ; une vibration (Android) attire l'œil quand il apparaît. */
function setAlert(next: Alert): void {
  if (next && next !== alert) navigator.vibrate?.([300, 120, 300]);
  alert = next;
  const boat = document.querySelector<HTMLElement>('.boat')!;
  if (next) boat.dataset.alert = next;
  else delete boat.dataset.alert;
  el('alert').hidden = !next;
}

const side = (starboard: boolean): string => (starboard ? 'tribord (droite)' : 'bâbord (gauche)');

function updateAlert(a: Advice, now: number): void {
  const heel = manual ? 0 : compass.heel;
  const speed = manual ? null : gps.speed();
  const next = watch.update({ time: now / 1000, twa: a.twa, side: a.tack === 'tribord' ? 1 : -1, heel, speed });
  if (next !== alert) setAlert(next);
  const starboard = a.tack === 'tribord';
  if (next === 'empannage') {
    setText('alertTitle', 'Préparez l’empannage !');
    setText('alertText', 'Baissez la tête, bordez la GV, puis choquez-la de l’autre côté.');
  } else if (next === 'risque-empannage') {
    // Lofer un peu = tourner du côté du vent ; on reste au vent arrière.
    setText('alertTitle', 'Risque d’empannage');
    setText('alertText', `Barrez ${safeTurn(a)}° vers ${side(starboard)} : vous restez vent arrière.`);
    el('alertTurn').setAttribute('transform', starboard ? 'scale(-1, 1)' : '');
  } else if (next === 'gite') {
    setText('alertTitle', `Trop penché : ${Math.round(Math.abs(radToDeg(heel)))}°`);
    setText('alertText', 'Choquez la grand-voile. Si ça continue, prenez un ris.');
    el('alertHeel').setAttribute('transform', `rotate(${Math.round(radToDeg(heel))})`);
  } else if (next) {
    // Abattre = tourner du côté opposé au vent.
    setText('alertTitle', next === 'serre' ? 'Trop face au vent' : `Presque arrêté : ${knotsText(speed)} nd`);
    setText('alertText', `${next === 'serre' ? 'Le bateau va s’arrêter. Tournez' : 'Tournez vite'} vers ${side(!starboard)}.`);
    el('alertTurn').setAttribute('transform', starboard ? '' : 'scale(-1, 1)');
  }
  el('alertHeel').style.display = next === 'gite' ? '' : 'none';
  el('alertBoom').style.display = next === 'empannage' ? '' : 'none';
  el('alertTurn').style.display = next === 'serre' || next === 'arrete' || next === 'risque-empannage' ? '' : 'none';
}

/** Degrés à tourner pour rejoindre le cap sûr, arrondis à 5 : on ne barre pas au degré près. */
function safeTurn(a: Advice): number {
  const fromWind = wrapAngle2Pi(a.tack === 'tribord' ? a.twa : -a.twa);
  return Math.max(5, Math.round(radToDeg(fromWind - SAFE_RUN) / 5) * 5);
}

/** Vitesse en nœuds à la française, ou un tiret tant que le GPS cherche. */
function knotsText(speed: number | null): string {
  return speed === null ? '–' : msToKnots(speed).toFixed(1).replace('.', ',');
}

/** Consigne du bas d'écran ; null = l'image des trois cas des penons. */
function tipFor(a: Advice): string | null {
  if (alert === 'gite') return 'Une fois le bateau redressé, reprenez le réglage conseillé.';
  if (alert === 'empannage') return `Vous ne voulez pas empanner ? Barrez vers ${side(a.tack === 'tribord')}.`;
  if (alert === 'risque-empannage') return 'La flèche verte montre le cap sûr : amenez-y l’étrave.';
  if (alert === 'arrete') return 'Il ne tourne plus ? Tenez le génois du côté du vent : il pousse l’étrave.';
  if (alert === 'serre') return 'Sortez l’étrave de la zone rouge, puis réglez les voiles.';
  return TIPS[a.pointOfSail];
}

function setText(id: string, text: string): void {
  const node = el(id);
  if (node.textContent !== text) node.textContent = text;
}

function sailText(id: SailId, a: Advice): string {
  // Trop de gîte : ne pas afficher « Bordée » juste sous « Choquez ».
  if (alert === 'gite' && id === 'main') return 'Choquez !';
  if (alert === 'empannage' && id === 'main') return 'Bordez !';
  const state: TelltaleState = a.sails[id].telltales;
  if (state === 'battent') return 'Elle bat';
  if (state === 'illisibles') return 'En ciseaux';
  return sheetLabel(a.sails[id].angle);
}

function showBanner(now: number): void {
  let text: string | null = null;
  if (!manual && !compass.flat) text = 'Tenez le téléphone à plat.';
  else if (!manual && compass.poor) text = 'Compas imprécis : faites un 8 avec le téléphone, loin des aimants.';
  else if (screen === 'trim' && now < noticeUntil) text = banner.textContent;
  if (text && banner.textContent !== text) banner.textContent = text;
  banner.hidden = !text;
}

const FRAME_MS = 1000 / 30;
let last = 0;
let lastText = 0;

function frame(now: number): void {
  requestAnimationFrame(frame);
  if ((screen !== 'aim' && screen !== 'trim') || now - last < FRAME_MS - 4) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const heading = manual ? -degToRad(Number(turn.value)) : compass.update(dt);
  const refreshText = now - lastText > 300;
  if (refreshText) {
    lastText = now;
    showBanner(now);
  }

  if (screen === 'aim') {
    if (refreshText) setText('heading', `${Math.round(radToDeg(wrapAngle2Pi(heading))) % 360}°`);
    view.draw(SCENE_FACE_WIND, dt);
    return;
  }
  advice = adviseTrim(windFrom - heading, force, advice);
  if (refreshText) updateAlert(advice, now);
  const trim = school ? schoolTrim(advice.awa, advice.tack === 'tribord' ? 1 : -1, { jibPort: pads.jibPort.value, main: pads.main.value, jibStarboard: pads.jibStarboard.value }) : null;
  view.draw({ ...sceneOf(advice, trim), alert }, dt);
  for (const id of ['main', 'jib'] as const) cards[id].animate(now / 1000, (trim ? trim[id] : advice.sails[id]).telltales, advice.awa >= 0);
  trimKey.animate(now / 1000, advice.awa >= 0);
  if (!refreshText) return;
  setText('pos', POINT_OF_SAIL_LABEL[advice.pointOfSail]);
  setText('tack', advice.pointOfSail === 'vent-debout' ? 'Zone où l’on n’avance pas' : `${advice.tack === 'tribord' ? 'Tribord' : 'Bâbord'} amures, vent à ${Math.round(Math.abs(radToDeg(advice.twa)))}°`);
  el('speed').hidden = manual || !gps.available;
  setText('knots', knotsText(gps.speed()));
  const tip = tipFor(advice);
  setText('tip', tip ?? '');
  el('tip').hidden = tip === null;
  el('key').hidden = tip !== null;
  if (trim) {
    showSchool(trim, advice);
    return;
  }
  for (const id of ['main', 'jib'] as const) cards[id].set(sailText(id, advice), clamp(Math.abs(radToDeg(advice.sails[id].angle)) / 80, 0, 1));
}

/** Jugement des deux voiles et rôle de chaque écoute de génois. */
function showSchool(trim: SchoolTrim, a: Advice): void {
  const noGo = a.pointOfSail === 'vent-debout';
  for (const id of ['main', 'jib'] as const) {
    const v = trim[id].verdict;
    const text = noGo && v !== 'contre' ? 'Abattez' : VERDICT_LABEL[v];
    cards[id].set(text, 0);
    el(`card-${id}`).toggleAttribute('data-good', !noGo && (v === 'bon' || v === 'ciseaux'));
  }
  pads.main.role('↑ choque  ↓ borde', 'works');
  const windward: SheetId = a.tack === 'tribord' ? 'jibStarboard' : 'jibPort';
  const leeward: SheetId = a.tack === 'tribord' ? 'jibPort' : 'jibStarboard';
  const wing = trim.jib.telltales === 'illisibles';
  pads[wing ? windward : leeward].role('elle travaille', 'works');
  if (trim.holding) pads[windward].role('choquez-la', 'holds');
  // Génois caché par la grand-voile : l'écoute au vent peut l'amener en ciseaux.
  else pads[wing ? leeward : windward].role(trim.jib.verdict === 'devente' ? 'tirez-la' : 'libre', 'free');
}

function setSchool(on: boolean): void {
  school = on;
  const boat = document.querySelector<HTMLElement>('.boat')!;
  boat.toggleAttribute('data-school', on);
  const button = el('school');
  // Le bouton nomme le mode où il mène.
  button.textContent = on ? 'Auto' : 'École';
  for (const id of ['main', 'jib'] as const) el(`card-${id}`).removeAttribute('data-good');
  // On reprend la main sur le réglage affiché : à l'élève de le garder bon quand le cap change.
  if (on && advice) {
    const sheets = sheetsFromAdvice(advice);
    for (const id of ['jibPort', 'main', 'jibStarboard'] as const) pads[id].set(sheets[id]);
  }
}

function setForce(next: WindForce): void {
  force = next;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-force]')) b.setAttribute('aria-checked', String(b.dataset.force === next));
}

/** Copie hors ligne : sur l'eau, le réseau manque souvent. */
function installOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = async (): Promise<void> => {
    try {
      await navigator.serviceWorker.register('./sw.js');
      const ready = await navigator.serviceWorker.ready;
      const files = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => u.startsWith(location.origin) && !u.endsWith('/sw.js'));
      ready.active?.postMessage({ page: location.origin + location.pathname, files });
    } catch {
      /* Pas de copie : l'application reste utilisable avec du réseau. */
    }
  };
  if (document.readyState === 'complete') void register();
  else window.addEventListener('load', () => void register());
}

// Statistiques : connexion et durée de la visite (back-office /stats).
trackVisits();

el('start').addEventListener('click', () => void start());
el('retry').addEventListener('click', () => show('start'));
el('manual').addEventListener('click', goManual);
el('validate').addEventListener('click', () => {
  windFrom = compass.update(0);
  turn.hidden = true;
  showTrim('Vent enregistré. Posez le téléphone à plat, le haut vers l’étrave.');
});
el('school').addEventListener('click', () => setSchool(!school));
el('again').addEventListener('click', () => show(manual ? 'start' : 'aim'));
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-force]')) b.addEventListener('click', () => setForce(b.dataset.force as WindForce));
window.addEventListener('resize', layout);
// Les textes changent la hauteur du dessin : on recale la toile pour ne pas déformer le bateau.
new ResizeObserver(() => view.resize()).observe(el('view'));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && (screen === 'aim' || screen === 'trim')) void keepAwake();
});

setForce('moyen');
if (new URLSearchParams(location.search).has('demo')) goManual();
else if (browserIsPhone()) show('start');
else {
  setText('url', location.origin + location.pathname);
  show('computer');
}
installOffline();
requestAnimationFrame(frame);
