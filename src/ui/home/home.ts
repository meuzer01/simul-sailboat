/**
 * ACCUEIL (demande de fab) : à l'arrivée sur le site, la vidéo de démonstration
 * tourne en fond, sans le son, et une fenêtre façon course au large montre les
 * scores de la dernière course du challenge, pour donner envie de courir.
 *
 * Le jeu se charge derrière ; sa boucle ne démarre qu'après le choix du joueur
 * (main.ts), pour laisser la machine à la vidéo.
 *
 * Pas d'accueil avec ?accueil=0, ni au retour du lien de validation d'un compte (?compte=…).
 */
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-800-italic.css';
import './home.css';
import { fetchScores, savedAccount, type Scores } from '@/regatta/api';
import { formatRaceTime } from '@/regatta/regatta';
import { CUP_LOGO, CUP_NAME, CUP_RACES, esc, raceLabel, rankText, resetText, weekWindText } from '@/ui/regatta/regattaUi';
import { gapText, lastFinishedWeek, weekRange } from './homeText';

export type HomeChoice = 'regate' | 'libre';

const MEDIA = `${import.meta.env.BASE_URL}accueil/`;
/** Lignes montrées : le tableau complet est dans la fenêtre Régate. */
const ROWS = 5;

type HomeView = 'course' | 'general';

export function homeWanted(search: string): boolean {
  const q = new URLSearchParams(search);
  return q.get('accueil') !== '0' && !q.has('compte');
}

export class Home {
  /** Résolue quand le joueur a choisi. */
  readonly choice: Promise<HomeChoice>;
  private readonly root: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly list: HTMLElement;
  private readonly title: HTMLElement;
  private view: HomeView = 'course';
  /** Dernière course terminée, et course en cours. */
  private last: Scores | null = null;
  private current: Scores | null = null;
  private status = 'Chargement des scores…';

  constructor(host: HTMLElement) {
    const root = document.createElement('div');
    root.className = 'home';
    root.innerHTML = `
      <video class="home-video" muted loop playsinline preload="auto" poster="${MEDIA}affiche.jpg" aria-hidden="true" tabindex="-1"></video>
      <main class="home-panel" aria-labelledby="home-title">
        <header>
          <img src="${CUP_LOGO}" alt="The Frenchy Sailor" width="72" height="72">
          <div><h1 id="home-title">${CUP_NAME}</h1><p>Régate du lac de la Forêt d’Orient</p></div>
        </header>
        <div class="home-tabs">
          <button type="button" data-view="course">Dernière course</button>
          <button type="button" data-view="general">Classement général</button>
        </div>
        <p class="home-caption"></p>
        <div class="home-scores" aria-live="polite"></div>
        <p class="home-now" hidden></p>
        <div class="home-actions">
          <button type="button" class="home-race" data-choice="regate">Courir la régate</button>
          <button type="button" class="home-free" data-choice="libre">Naviguer librement</button>
        </div>
      </main>`;
    host.appendChild(root);
    this.root = root;
    this.video = root.querySelector('video')!;
    this.list = root.querySelector('.home-scores')!;
    this.title = root.querySelector('.home-caption')!;

    root.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) =>
      b.addEventListener('click', () => {
        this.view = b.dataset.view as HomeView;
        this.render();
      }),
    );
    this.choice = new Promise((resolve) => {
      root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((b) =>
        b.addEventListener('click', () => {
          // Le jeu finit peut-être de se charger : on le dit, et on n'accepte qu'un choix.
          root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((x) => (x.disabled = true));
          b.textContent = 'Préparation du bateau…';
          resolve(b.dataset.choice as HomeChoice);
        }),
      );
    });

    // Les touches ne vont ni au bateau ni à l'aide, ouverts derrière.
    window.addEventListener('keydown', swallow, true);
    window.addEventListener('keyup', swallow, true);
    this.startVideo();
    this.render();
    void this.load();
  }

  close(): void {
    window.removeEventListener('keydown', swallow, true);
    window.removeEventListener('keyup', swallow, true);
    // Libère le décodeur et arrête le téléchargement.
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.root.remove();
  }

  /** Vidéo cadrée pour l'écran ; l'affiche fixe suffit si l'on préfère moins d'animations ou de données. */
  private startVideo(): void {
    const saveData = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const portrait = window.matchMedia('(max-aspect-ratio: 4/5)').matches;
    this.video.muted = true; // la propriété, pas seulement l'attribut : exigée pour la lecture automatique
    this.video.src = `${MEDIA}${portrait ? 'video-portrait' : 'video'}.mp4`;
    this.video.play().catch(() => undefined); // lecture refusée (économie d'énergie) : l'affiche reste
  }

  private async load(): Promise<void> {
    try {
      const account = savedAccount();
      this.current = await fetchScores(account);
      const week = lastFinishedWeek(this.current);
      this.last = week === null ? this.current : await fetchScores(account, week);
    } catch {
      this.status = 'Les scores sont indisponibles pour le moment.';
    }
    this.render();
  }

  private render(): void {
    this.root.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === this.view)));
    this.renderNow();
    const s = this.last;
    if (!s) {
      this.title.textContent = '';
      this.list.innerHTML = `<p class="home-empty">${this.status}</p>`;
      return;
    }
    if (this.view === 'course') this.renderRace(s);
    else this.renderGeneral(s);
  }

  private renderRace(s: Scores): void {
    this.title.textContent = [raceLabel(s.semaine.n), weekRange(s.semaine.debut, s.semaine.fin), `vent ${weekWindText(s.semaine.vent)}`].filter(Boolean).join(' · ');
    const best = s.top[0]?.tempsS ?? 0;
    this.list.innerHTML = s.top.length
      ? rows(s.top.slice(0, ROWS).map((l) => ({
          rang: l.rang,
          pseudo: l.pseudo,
          cells: [['Temps', formatRaceTime(l.tempsS)], ['Écart', gapText(l.tempsS, best) || '–'], ['Points', l.points === null ? '–' : String(l.points)]],
        })))
      : '<p class="home-empty">Personne n’a terminé cette course. La place est libre !</p>';
  }

  private renderGeneral(s: Scores): void {
    const done = Math.min(CUP_RACES, Math.max(0, s.challenge.semaine - 1));
    this.title.textContent = `Après ${done} course${done > 1 ? 's' : ''} sur ${CUP_RACES}`;
    this.list.innerHTML = s.classement.lignes.length
      ? rows(s.classement.lignes.slice(0, ROWS).map((l) => ({
          rang: l.rang,
          pseudo: l.pseudo,
          // Courses terminées seulement, comme les points (celle de la semaine compte lundi).
          cells: [['Courses', `${l.parCourse.filter((c) => c && !('absent' in c) && !c.provisoire).length}/${CUP_RACES}`], ['Points', String(l.points)]],
        })))
      : '<p class="home-empty">Le classement s’ouvrira à la première arrivée.</p>';
  }

  /** Course en cours : vent, date limite et temps à battre. */
  private renderNow(): void {
    const el = this.root.querySelector<HTMLElement>('.home-now')!;
    const s = this.current;
    el.hidden = !s;
    if (!s) return;
    const leader = s.top[0];
    const beat = leader ? `Temps à battre : <b>${formatRaceTime(leader.tempsS)}</b> (${esc(leader.pseudo)})` : 'Aucun temps pour l’instant : soyez le premier !';
    el.innerHTML = `<strong>${raceLabel(s.semaine.n)} en cours</strong><span>${beat}</span><span>Vent ${weekWindText(s.semaine.vent)}, jusqu’au ${resetText(s.semaine.fin)}</span>`;
  }
}

interface Row {
  rang: number;
  pseudo: string;
  cells: string[][];
}

function rows(lines: Row[]): string {
  return `<ol>${lines
    .map(
      (l, i) => `<li style="--i:${i}"><span class="home-rank" aria-label="${rankText(l.rang)}">${l.rang}</span><b class="home-name">${esc(l.pseudo)}</b>${l.cells
        .map(([k, v]) => `<span class="home-cell"><small>${k}</small><b>${v}</b></span>`)
        .join('')}</li>`,
    )
    .join('')}</ol>`;
}

/** Bloque la diffusion, pas l'effet natif : Tab, Entrée et Espace servent toujours les boutons de l'accueil. */
function swallow(e: KeyboardEvent): void {
  e.stopImmediatePropagation();
}
