/**
 * BACK-OFFICE (page /stats, demande de fab) : connexion, puis rubrique
 * « Régate et challenge » (tableaux complets, robots auto/manuel, temps
 * manuels des robots). Le serveur vérifie l'identifiant et le mot de passe à
 * chaque requête (server/adminAuth.mjs) ; ils sont gardés le temps de l'onglet
 * (sessionStorage), jamais en cookie.
 */
import { WEATHERS, type Ambiance, type GameSettings, type Weather } from '@/settings/gameSettings';
import { STORM_START_WIND } from '@/regatta/storm';
import { COURSE_LABEL, isCourseId, type CourseId } from '@/regatta/gates';
import { formatRaceTime } from '@/regatta/regatta';

const KEY = 'simulboat.admin';
let auth: string | null = typeof sessionStorage === 'undefined' ? null : sessionStorage.getItem(KEY);

export class AuthError extends Error {}

/** fetch avec l'identifiant ; AuthError si refusé. */
export async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (auth) headers.set('Authorization', `Basic ${auth}`);
  const res = await fetch(url, { ...init, headers, cache: 'no-store' });
  if (res.status === 401 || res.status === 503 || res.status === 429) {
    const msg = ((await res.json().catch(() => null)) as { erreur?: string } | null)?.erreur ?? `HTTP ${res.status}`;
    throw new AuthError(msg);
  }
  return res;
}

const b64 = (s: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** Affiche le formulaire de connexion jusqu'à ce que le serveur accepte. */
export function login(onOk: () => void, error = ''): void {
  const form = document.getElementById('login') as HTMLFormElement;
  const err = document.getElementById('loginError')!;
  document.getElementById('dash')!.hidden = true;
  form.hidden = false;
  err.textContent = error;
  form.querySelector<HTMLInputElement>('input')?.focus();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = new FormData(form);
    auth = b64(`${String(d.get('user') ?? '')}:${String(d.get('pass') ?? '')}`);
    try {
      const r = await adminFetch('/api/admin/moi');
      if (!r.ok) throw new AuthError(`HTTP ${r.status}`);
      sessionStorage.setItem(KEY, auth);
      form.hidden = true;
      form.reset();
      onOk();
    } catch (x) {
      auth = null;
      err.textContent = x instanceof Error ? x.message : String(x);
    }
  };
}

export function logout(): void {
  auth = null;
  sessionStorage.removeItem(KEY);
  location.reload();
}

// ------------------------------------------------------------------ régate

interface Line { rang: number; pseudo: string; tempsS: number; le: string; courses: number; points: number | null }
interface CupLine { rang: number; pseudo: string; points: number; courues: number; tempsCumuleS?: number | null; parCourse: ({ rang: number; points: number; provisoire?: boolean } | { absent: true; points: number } | null)[] }
interface AdminRegatta {
  challenge: { nom: string; courses: number; semaine: number };
  semaine: { n: number; enCours: boolean; vent: { dirDeg: number; forceKmh: number }; parcours: CourseId; fin: string };
  top: Line[];
  participants: number;
  classement: { lignes: CupLine[]; participants: number };
  comptes: number;
  robots: { mode: 'auto' | 'manuel'; pseudos: string[]; programme: { pseudo: string; at: string; boost: boolean; fait: boolean }[] };
  semaines: { n: number; dirDeg: number; forceKmh: number; parcours: CourseId }[];
  ventProchain: { mode: 'auto' | 'manuel'; dirDeg: number; forceKmh: number; n: number; debut: string };
  parcoursProchain: CourseId;
  validationEmail: { actif: boolean; envoiPret: boolean };
  listeComptes: { pseudo: string; email: string | null; info: string; creeLe: string; emailValide: boolean }[];
}

const esc = (x: string): string => x.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const dateFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const label = (n: number, total: number): string => (n === 0 ? 'Semaine d’essai' : n > total ? `Semaine ${n} (hors challenge)` : `Course ${n}/${total}`);

/** « 13:42,5 » ou « 13:42.5 » ou « 822,5 » → secondes. */
export function parseRaceTime(txt: string): number | null {
  const m = /^\s*(?:(\d{1,3}):)?(\d{1,4})(?:[,.](\d))?\s*$/.exec(txt);
  if (!m) return null;
  const min = m[1] ? Number(m[1]) : 0;
  const sec = Number(m[2]);
  if (m[1] && sec >= 60) return null;
  return min * 60 + sec + (m[3] ? Number(m[3]) / 10 : 0);
}

let week: number | undefined;
let data: AdminRegatta | null = null;

export async function loadRegatta(): Promise<void> {
  const res = await adminFetch(`/api/admin/regate${week === undefined ? '' : `?semaine=${week}`}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  data = (await res.json()) as AdminRegatta;
  render();
}

function render(): void {
  const d = data!;
  const total = d.challenge.courses;
  const bots = new Set(d.robots.pseudos.map((p) => p.toLowerCase()));
  const isBot = (p: string): boolean => bots.has(p.toLowerCase());
  document.getElementById('regNote')!.textContent = `(${d.challenge.nom} · ${label(d.challenge.semaine, total)} en cours · ${d.comptes} comptes joueurs)`;

  const sel = document.getElementById('regWeek') as HTMLSelectElement;
  sel.innerHTML = d.semaines.map((w) => `<option value="${w.n}" ${w.n === d.semaine.n ? 'selected' : ''}>${label(w.n, total)}${w.n === d.challenge.semaine ? ' (en cours)' : ''}</option>`).join('');
  sel.onchange = () => {
    week = Number(sel.value) === d.challenge.semaine ? undefined : Number(sel.value);
    void loadRegatta();
  };
  document.getElementById('regWind')!.textContent = `Vent ${String(d.semaine.vent.dirDeg).padStart(3, '0')}° · ${d.semaine.vent.forceKmh} km/h · régate ${d.semaine.parcours}${d.semaine.enCours ? ` · fin ${dateFmt.format(new Date(d.semaine.fin))}` : ''}`;

  const wk = d.top.map((l) => `<tr class="${isBot(l.pseudo) ? 'bot' : ''}"><td>${l.rang}</td><td>${esc(l.pseudo)}</td><td>${formatRaceTime(l.tempsS)}</td><td>${l.points ?? ''}</td><td>${l.courses}</td></tr>`);
  document.getElementById('regWeekTable')!.innerHTML = `<thead><tr><th>#</th><th>Pseudo</th><th>Meilleur temps</th><th>Points</th><th>Essais</th></tr></thead><tbody>${wk.join('') || '<tr><td colspan="5" class="dim">Aucun temps.</td></tr>'}</tbody>`;

  const cell = (c: CupLine['parCourse'][number]): string =>
    !c ? '<td class="dim">·</td>' : 'absent' in c ? `<td class="error">${c.points || 0}</td>` : `<td${c.provisoire ? ' class="dim"' : ''}>${c.points}</td>`;
  const cup = d.classement.lignes.map((l) => `<tr class="${isBot(l.pseudo) ? 'bot' : ''}"><td>${l.rang}</td><td>${esc(l.pseudo)}</td><td><b>${l.points}</b>${l.tempsCumuleS == null ? '' : ` <small>${formatRaceTime(l.tempsCumuleS)}</small>`}</td><td>${l.courues}/${total}</td>${l.parCourse.map(cell).join('')}</tr>`);
  const heads = Array.from({ length: total }, (_, i) => `<th>C${i + 1}</th>`).join('');
  document.getElementById('regCup')!.innerHTML = `<thead><tr><th>#</th><th>Pseudo</th><th>Points</th><th>Régates</th>${heads}</tr></thead><tbody>${cup.join('') || `<tr><td colspan="${4 + total}" class="dim">Aucun concurrent pour l’instant.</td></tr>`}</tbody>`;

  renderNextWind(d);

  renderNextCourse(d);
  renderAccounts(d);

  // Robots
  const manual = d.robots.mode === 'manuel';
  document.querySelectorAll<HTMLButtonElement>('#robotSwitch [data-mode]').forEach((b) => {
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(b.dataset.mode === d.robots.mode));
    b.onclick = () => void setMode(b.dataset.mode as 'auto' | 'manuel');
  });
  document.getElementById('robotHelp')!.textContent = manual
    ? 'Manuel : les robots ne courent plus seuls ; ajoutez leurs temps ci-dessous (course en cours).'
    : 'Auto : 2 à 4 temps par robot et par semaine (lundi → samedi soir), entre le 1er et le 8e, et un « boost » mercredi-jeudi.';
  const form = document.getElementById('robotForm') as HTMLFormElement;
  form.hidden = !manual;
  form.querySelector('select')!.innerHTML = d.robots.pseudos.map((p) => `<option>${esc(p)}</option>`).join('');
  form.onsubmit = (e) => {
    e.preventDefault();
    void addTime(form);
  };
  const plan = d.robots.programme.map((r) => `<tr><td>${esc(dateFmt.format(new Date(r.at)))}</td><td>${esc(r.pseudo)}</td><td>${r.boost ? 'boost (bat le 1er de 2 à 7 s)' : 'temps entre le 1er et le 8e'}</td><td>${r.fait ? 'fait' : manual ? '<span class="dim">suspendu (manuel)</span>' : 'à venir'}</td></tr>`);
  document.getElementById('robotPlan')!.innerHTML = plan.length
    ? `<thead><tr><th>Programme de la semaine</th><th>Robot</th><th>Type</th><th>État</th></tr></thead><tbody>${plan.join('')}</tbody>`
    : '<tbody><tr><td class="dim">Pas de programme cette semaine (les robots courent à partir de la course 1).</td></tr></tbody>';
}

/** Comptes des joueurs (e-mail et info visibles ici seulement) et interrupteur de validation par e-mail. */
function renderAccounts(d: AdminRegatta): void {
  const v = d.validationEmail;
  document.querySelectorAll<HTMLButtonElement>('#mailSwitch [data-mail]').forEach((b) => {
    const on = b.dataset.mail === 'on';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on === v.actif));
    b.disabled = on && !v.envoiPret && !v.actif;
    b.title = b.disabled ? 'Aucun envoi d’e-mail configuré sur le serveur' : '';
    b.onclick = () => void setMailValidation(on);
  });
  const help = document.getElementById('mailHelp')!;
  if (!help.classList.contains('error')) {
    help.textContent = v.actif
      ? 'Activée : à l’inscription, le joueur reçoit un lien à cliquer (valable 7 jours) ; sans validation il ne peut pas lancer la régate.'
      : v.envoiPret
        ? 'Désactivée : seule la forme de l’e-mail est vérifiée.'
        : 'Désactivée : seule la forme de l’e-mail est vérifiée. L’envoi d’e-mails n’est pas encore branché sur le serveur, l’activation est donc bloquée.';
  }
  const list = d.listeComptes ?? [];
  const sans = list.filter((c) => !c.email).length;
  document.getElementById('accNote')!.textContent = `(${list.length} compte${list.length > 1 ? 's' : ''}${sans ? ` · ${sans} sans e-mail, à ajouter à leur prochaine connexion` : ''})`;
  const rows = list.map((c) => `<tr><td>${esc(c.pseudo)}</td><td>${c.email ? esc(c.email) : '<span class="dim">pas encore</span>'}</td><td>${c.email ? (c.emailValide ? 'validé' : '<span class="dim">non validé</span>') : ''}</td><td class="info">${esc(c.info)}</td><td>${esc(dateFmt.format(new Date(c.creeLe)))}</td></tr>`);
  document.getElementById('accTable')!.innerHTML = `<thead><tr><th>Pseudo</th><th>E-mail</th><th>Validation</th><th>Info personnelle</th><th>Créé le</th></tr></thead><tbody>${rows.join('') || '<tr><td colspan="5" class="dim">Aucun compte.</td></tr>'}</tbody>`;
}

async function setMailValidation(actif: boolean): Promise<void> {
  if (data?.validationEmail.actif === actif) return;
  const help = document.getElementById('mailHelp')!;
  const res = await adminFetch('/api/admin/validation-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ actif }) });
  const r = (await res.json().catch(() => ({}))) as { erreur?: string };
  help.className = res.ok ? 'muted' : 'error';
  if (!res.ok) help.textContent = r.erreur ?? `Erreur ${res.status}`;
  await loadRegatta();
}

function renderNextWind(d: AdminRegatta): void {
  const v = d.ventProchain;
  const manual = v.mode === 'manuel';
  document.querySelectorAll<HTMLButtonElement>('#ventSwitch [data-vmode]').forEach((b) => {
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(b.dataset.vmode === v.mode));
    b.onclick = () => void saveNextWind(b.dataset.vmode as 'auto' | 'manuel');
  });
  const quand = `${label(v.n, d.challenge.courses)}, ${dateFmt.format(new Date(v.debut))}`;
  document.getElementById('ventHelp')!.textContent = manual
    ? `Manuel : ${quand} : vent ${String(v.dirDeg).padStart(3, '0')}° à ${v.forceKmh} km/h (et les suivantes, tant que vous restez en manuel). La course en cours ne change pas.`
    : d.parcoursProchain === 'tempete'
      ? `Auto : ${quand} : vent de départ de la course tempête, ${STORM_START_WIND.fromDeg}° à ${STORM_START_WIND.speedKmh} km/h.`
      : `Auto : ${quand} : vent tiré au sort au reset (au moins 30° d’écart, jamais 45-145° ni 240-300°, force 15, 30, 55 ou 70 km/h).`;
  const form = document.getElementById('ventForm') as HTMLFormElement;
  form.hidden = !manual;
  const dir = form.elements.namedItem('dirDeg') as HTMLInputElement;
  const force = form.elements.namedItem('forceKmh') as HTMLInputElement;
  if (document.activeElement !== dir) dir.value = String(v.dirDeg);
  if (document.activeElement !== force) force.value = String(v.forceKmh);
  form.onsubmit = (e) => {
    e.preventDefault();
    void saveNextWind('manuel', Number(dir.value), Number(force.value));
  };
}

function renderNextCourse(d: AdminRegatta): void {
  const sel = document.getElementById('courseSelect') as HTMLSelectElement;
  if (!sel.options.length) for (const [id, name] of Object.entries(COURSE_LABEL)) sel.add(new Option(name, id));
  sel.value = d.parcoursProchain;
  sel.onchange = () => {
    if (isCourseId(sel.value)) void saveNextCourse(sel.value);
  };
  document.getElementById('courseHelp')!.textContent =
    `${label(d.ventProchain.n, d.challenge.courses)}, ${dateFmt.format(new Date(d.ventProchain.debut))} : régate « ${d.parcoursProchain} » (et les suivantes, jusqu’au prochain changement). La course en cours (« ${d.semaines.find((w) => w.n === d.challenge.semaine)?.parcours ?? 'classique'} ») ne change pas.`;
}

async function saveNextCourse(parcours: CourseId): Promise<void> {
  const msg = document.getElementById('courseMsg')!;
  const res = await adminFetch('/api/admin/parcours', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parcours }) });
  const r = (await res.json().catch(() => ({}))) as { erreur?: string };
  msg.className = res.ok ? 'ok' : 'error';
  msg.textContent = res.ok ? 'Enregistré.' : (r.erreur ?? `Erreur ${res.status}`);
  await loadRegatta();
}

async function saveNextWind(mode: 'auto' | 'manuel', dirDeg?: number, forceKmh?: number): Promise<void> {
  const msg = document.getElementById('ventMsg')!;
  const res = await adminFetch('/api/admin/vent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode, dirDeg, forceKmh }) });
  const r = (await res.json().catch(() => ({}))) as { erreur?: string };
  msg.className = res.ok ? 'ok' : 'error';
  msg.textContent = res.ok ? (dirDeg === undefined ? '' : 'Enregistré.') : (r.erreur ?? `Erreur ${res.status}`);
  await loadRegatta();
}

async function setMode(mode: 'auto' | 'manuel'): Promise<void> {
  if (data?.robots.mode === mode) return;
  await adminFetch('/api/admin/robots/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
  await loadRegatta();
}

async function addTime(form: HTMLFormElement): Promise<void> {
  const msg = document.getElementById('robotMsg')!;
  const fd = new FormData(form);
  const tempsS = parseRaceTime(String(fd.get('temps') ?? ''));
  if (tempsS === null) {
    msg.className = 'error';
    msg.textContent = 'Temps illisible : écrivez par exemple 13:42,5';
    return;
  }
  const res = await adminFetch('/api/admin/robots/temps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pseudo: fd.get('pseudo'), tempsS }) });
  const r = (await res.json().catch(() => ({}))) as { erreur?: string; pseudo?: string; rang?: number; tempsS?: number };
  if (!res.ok) {
    msg.className = 'error';
    msg.textContent = r.erreur ?? `Erreur ${res.status}`;
    return;
  }
  msg.className = 'ok';
  msg.textContent = `${r.pseudo} : ${formatRaceTime(r.tempsS ?? tempsS)} enregistré (${r.rang}e de la course).`;
  (form.elements.namedItem('temps') as HTMLInputElement).value = '';
  week = undefined;
  await loadRegatta();
}

// ------------------------------------------------------------------ réglages du jeu


/** Rubrique « Réglages du jeu » : jour ou coucher de soleil, météo, mouettes, voilier fantôme (lu par le jeu au démarrage). */
export async function loadSettings(): Promise<void> {
  const res = await adminFetch('/api/admin/reglages');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  renderSettings((await res.json()) as GameSettings);
}

function renderSettings(s: GameSettings): void {
  document.querySelectorAll<HTMLButtonElement>('#skySwitch [data-sky]').forEach((b) => {
    const ciel: Ambiance = b.dataset.sky === 'couchant' ? 'couchant' : 'jour';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(ciel === s.ciel));
    b.onclick = () => void saveSettings({ ciel }, 'skyHelp');
  });
  document.getElementById('skyHelp')!.textContent = s.ciel === 'couchant'
    ? 'Soleil bas à l’ouest, ciel et eau orangés, pour tous les joueurs. Pris en compte au prochain chargement du jeu.'
    : 'Plein après-midi, pour tous les joueurs. Pris en compte au prochain chargement du jeu.';
  weatherSlider(s.meteo);
  document.querySelectorAll<HTMLButtonElement>('#gullSwitch [data-gulls]').forEach((b) => {
    const on = b.dataset.gulls === 'on';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on === s.mouettes));
    b.onclick = () => void saveSettings({ mouettes: on }, 'gullHelp');
  });
  document.getElementById('gullHelp')!.textContent = s.mouettes
    ? '100 mouettes posées sur l’eau, qui s’envolent à moins de 50 m d’un bateau, et 8 groupes en vol. Pris en compte au prochain chargement du jeu.'
    : 'Aucune mouette dans le jeu. Pris en compte au prochain chargement du jeu.';
  ghostSwitch('ghostFreeSwitch', s.fantomeNormal, (fantomeNormal) => ({ fantomeNormal }));
  ghostSwitch('ghostRaceSwitch', s.fantomeRegate, (fantomeRegate) => ({ fantomeRegate }));
  document.getElementById('ghostHelp')!.textContent = s.fantomeNormal || s.fantomeRegate
    ? 'Un voilier turquoise zigzague autour de la route du joueur et la coupe toutes les 5 minutes environ. Pris en compte au prochain chargement du jeu.'
    : 'Pas de voilier fantôme. Pris en compte au prochain chargement du jeu.';
}

/** Interrupteur du voilier fantôme pour un mode (navigation libre ou régate). */
function ghostSwitch(id: string, current: boolean, patch: (on: boolean) => Partial<GameSettings>): void {
  document.querySelectorAll<HTMLButtonElement>(`#${id} [data-ghost]`).forEach((b) => {
    const on = b.dataset.ghost === 'on';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(on === current));
    b.onclick = () => void saveSettings(patch(on), 'ghostHelp');
  });
}

const WEATHER_LABEL: Record<Weather, string> = { normal: 'Normal', brouillard: 'Brouillard', pluie: 'Forte pluie' };
const WEATHER_HELP: Record<Weather, string> = {
  normal: 'Temps dégagé.',
  brouillard: 'On ne voit pas à plus de 300 m environ.',
  pluie: 'Pluie battante, éclairs et tonnerre (avec un bouton pour couper le son).',
};

/** Curseur à 3 positions de la météo (les noms sous le curseur sont cliquables aussi). */
function weatherSlider(current: Weather): void {
  const range = document.getElementById('weatherRange') as HTMLInputElement;
  range.value = String(WEATHERS.indexOf(current));
  range.setAttribute('aria-valuetext', WEATHER_LABEL[current]);
  range.onchange = () => void saveSettings({ meteo: WEATHERS[Number(range.value)] ?? 'normal' }, 'weatherHelp');
  document.querySelectorAll<HTMLElement>('.slider3-labels [data-weather]').forEach((el) => {
    const meteo = el.dataset.weather as Weather;
    el.classList.toggle('on', meteo === current);
    el.onclick = () => void saveSettings({ meteo }, 'weatherHelp');
  });
  document.getElementById('weatherHelp')!.textContent = `${WEATHER_HELP[current]} Pris en compte au prochain chargement du jeu.`;
}

async function saveSettings(patch: Partial<GameSettings>, helpId: string): Promise<void> {
  const res = await adminFetch('/api/admin/reglages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) });
  if (res.ok) renderSettings((await res.json()) as GameSettings);
  else document.getElementById(helpId)!.innerHTML = `<span class="error">Erreur ${res.status}</span>`;
}
