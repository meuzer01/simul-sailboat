/**
 * RÉGATE DU LAC (demande de fab) : bouton « Régate » à côté du « ? », fenêtre
 * d'inscription (pseudo + mot de passe, ou connexion à un compte existant),
 * explication du parcours avec un plan animé, tableau des scores, puis bandeau
 * en haut de l'écran pendant la course (approche, compte à rebours, chrono,
 * prochaine bouée, bouton Abandonner) et résultat à l'arrivée.
 *
 * La course elle-même (ligne, compte à rebours, bouées) est suivie par la
 * simulation (src/regatta/regatta.ts) ; ici on ne fait qu'afficher, et envoyer
 * le temps au tableau des scores quand il est valable.
 *
 * Fenêtre ouverte : simulation en pause, et les touches tapées dans les champs
 * ne pilotent pas le bateau.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { COUNTDOWN, REGATTA_COURSE } from '@/regatta/course';
import { formatRaceTime, type RegattaState } from '@/regatta/regatta';
import {
  checkAccount,
  fetchScores,
  login,
  logout,
  register,
  savedAccount,
  submitResult,
  type Account,
  type Scores,
} from '@/regatta/api';
import { coursePlanSvg } from './coursePlan';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** « 12 min 34,5 s » pour les phrases ; le bandeau garde 12:34,5. */
function longTime(s: number): string {
  const [m, rest] = formatRaceTime(s).split(':');
  return Number(m) > 0 ? `${m} min ${rest} s` : `${rest} s`;
}

const rankText = (r: number): string => (r === 1 ? '1er' : `${r}e`);

type SubmitStatus = { kind: 'idle' } | { kind: 'sending' } | { kind: 'ok'; text: string } | { kind: 'error'; text: string };

export class RegattaUi implements UiLayer {
  private commands: CommandSink | null = null;
  private button!: HTMLButtonElement;
  private backdrop!: HTMLElement;
  private accountEl!: HTMLElement;
  private scoresEl!: HTMLElement;
  private launchButton!: HTMLButtonElement;
  private launchHint!: HTMLElement;
  private banner!: HTMLElement;
  private bannerMain!: HTMLElement;
  private bannerSub!: HTMLElement;
  private bannerActions!: HTMLElement;

  private account: Account | null = savedAccount();
  private mode: 'inscription' | 'connexion' = 'inscription';
  private busy = false;
  private formError = '';

  private open = false;
  private wasPaused = false;
  private simPaused = false;

  /** Dernier état affiché (pour ne réécrire le DOM que s'il change). */
  private lastBannerKey = '';
  private lastActions = '';
  private lastPhase: RegattaState['phase'] | null = null;
  private submit: SubmitStatus = { kind: 'idle' };

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    const host = hudRoot.parentElement ?? document.body;

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'regatta-button';
    b.innerHTML = '<span aria-hidden="true">⚑</span> Régate';
    b.title = 'Régate du lac : inscription, parcours et tableau des scores';
    noFocus(b);
    b.addEventListener('click', () => this.show());
    host.appendChild(b);
    this.button = b;

    // ---------------------------------------------------------------- fenêtre
    const bd = document.createElement('div');
    bd.className = 'regatta-backdrop';
    bd.setAttribute('role', 'dialog');
    bd.setAttribute('aria-modal', 'true');
    bd.setAttribute('aria-labelledby', 'regatta-title');
    bd.innerHTML = `
      <div class="regatta-dialog">
        <header>
          <h1 id="regatta-title">Inscription à la régate du lac</h1>
          <button type="button" class="regatta-close" aria-label="Fermer">×</button>
        </header>
        <div class="regatta-cols">
          <section class="regatta-left">
            <div class="regatta-account"></div>
            <h2>Le parcours</h2>
            <ol class="regatta-rules">
              <li>Approchez-vous de la <b class="red">ligne de départ</b> : pointillés rouges sur l’eau, entre la <b>bouée Sud</b> (au large du port) et le <b>bateau comité</b> (une barque). À moins de 50 m, un <b>compte à rebours de ${COUNTDOWN} s</b> démarre.</li>
              <li>À zéro, franchissez la ligne d’est en ouest : le <b>chrono</b> démarre. La franchir <b>avant zéro</b> = départ anticipé, régate perdue.</li>
              <li>Faites <b>un tour des bouées roses</b> dans le sens des aiguilles d’une montre : <b>Ouest, Nord puis Est</b>, en les laissant toujours <b>à l’extérieur du parcours</b> (sur tribord).</li>
              <li>Revenez sur la ligne, devenue <b>Arrivée</b>, et franchissez-la encore d’est en ouest, entre la bouée Sud et le comité : le chrono s’arrête et votre temps entre au tableau des scores. Bouée oubliée ou contournée par l’intérieur : temps non enregistré.</li>
            </ol>
            <p class="regatta-note">Pendant la régate, le vent est fixé à <b>30 km/h du Nord</b> (avec rafales et petites bascules), le déplacement reste à ×2 et la touche R fait perdre la course. La pause arrête le chrono.</p>
          </section>
          <section class="regatta-right">
            <figure class="regatta-plan">${coursePlanSvg()}</figure>
            <h2>Tableau des scores</h2>
            <div class="regatta-scores"><p class="muted">Chargement…</p></div>
          </section>
        </div>
        <footer>
          <button type="button" class="regatta-launch">Lancer la régate</button>
          <span class="regatta-launch-hint"></span>
        </footer>
      </div>`;
    host.appendChild(bd);
    this.backdrop = bd;
    this.accountEl = bd.querySelector('.regatta-account')!;
    this.scoresEl = bd.querySelector('.regatta-scores')!;
    this.launchButton = bd.querySelector('.regatta-launch')!;
    this.launchHint = bd.querySelector('.regatta-launch-hint')!;
    noFocus(this.launchButton);
    this.launchButton.addEventListener('click', () => this.launch());
    bd.querySelector('.regatta-close')!.addEventListener('click', () => this.hide());
    bd.addEventListener('pointerdown', (e) => {
      if (e.target === bd) this.hide();
    });
    // Fenêtre ouverte : les touches restent dans la fenêtre, rien ne part vers le
    // bateau ni vers l'aide (écouteur en capture, posé avant celui du tutoriel).
    bd.addEventListener('keydown', (e) => e.stopPropagation());
    window.addEventListener('keydown', this.onKeyDown, true);

    // ---------------------------------------------------------------- bandeau de course
    const bn = document.createElement('div');
    bn.className = 'regatta-banner';
    bn.setAttribute('aria-live', 'polite');
    bn.innerHTML = '<div class="rb-main"></div><div class="rb-sub"></div><div class="rb-actions"></div>';
    host.appendChild(bn);
    this.banner = bn;
    this.bannerMain = bn.querySelector('.rb-main')!;
    this.bannerSub = bn.querySelector('.rb-sub')!;
    this.bannerActions = bn.querySelector('.rb-actions')!;
    this.bannerActions.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act;
      if (act === 'abandon' || act === 'close') this.commands?.dispatch({ type: 'regatta', action: 'stop' });
      else if (act === 'again') this.commands?.dispatch({ type: 'regatta', action: 'start' });
      else if (act === 'scores') this.show();
    });

    this.renderAccount();
    if (this.account) {
      void checkAccount(this.account).then((a) => {
        this.account = a;
        this.renderAccount();
      });
    }
  }

  update(s: Readonly<SimState>): void {
    this.simPaused = s.paused;
    const r = s.regatta;
    this.button.classList.toggle('hidden', r !== null);
    this.banner.classList.toggle('open', r !== null);
    if (!r) {
      this.lastPhase = null;
      this.lastBannerKey = '';
      this.lastActions = '';
      return;
    }
    if (r.phase !== this.lastPhase) {
      if (r.phase === 'approche') this.submit = { kind: 'idle' };
      if (r.phase === 'arrivee' && r.result?.valid) this.sendResult(r.result.timeS);
      this.lastPhase = r.phase;
    }
    this.renderBanner(r, s);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.open) return;
    if (e.key === 'Escape') {
      this.hide();
      e.preventDefault();
    }
    // Saisie dans la fenêtre : on laisse arriver la touche au champ (arrêtée ensuite par la fenêtre).
    if (e.target instanceof Node && this.backdrop.contains(e.target)) return;
    e.stopImmediatePropagation();
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.button?.remove();
    this.backdrop?.remove();
    this.banner?.remove();
  }

  // ------------------------------------------------------------------ fenêtre

  show(): void {
    if (this.open) return;
    this.open = true;
    this.wasPaused = this.simPaused;
    this.commands?.dispatch({ type: 'pause', paused: true });
    this.backdrop.classList.add('open');
    this.renderAccount();
    void this.refreshScores();
    const first = this.accountEl.querySelector<HTMLInputElement>('input');
    first?.focus();
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.backdrop.classList.remove('open');
    const a = document.activeElement;
    if (a instanceof HTMLElement) a.blur();
    if (!this.wasPaused) this.commands?.dispatch({ type: 'pause', paused: false });
  }

  private launch(): void {
    if (!this.account) return;
    this.commands?.dispatch({ type: 'regatta', action: 'start' });
    this.hide();
  }

  private renderAccount(): void {
    const el = this.accountEl;
    if (this.account) {
      el.innerHTML = `<p class="regatta-who">Connecté : <b>${esc(this.account.pseudo)}</b> <button type="button" class="link" data-act="logout">Se déconnecter</button></p>`;
      el.querySelector('[data-act="logout"]')!.addEventListener('click', () => {
        const a = this.account;
        this.account = null;
        if (a) void logout(a);
        this.renderAccount();
        void this.refreshScores();
      });
    } else {
      const ins = this.mode === 'inscription';
      el.innerHTML = `
        <div class="regatta-tabs" role="tablist">
          <button type="button" role="tab" data-mode="inscription" aria-selected="${ins}">Créer un compte</button>
          <button type="button" role="tab" data-mode="connexion" aria-selected="${!ins}">J’ai déjà un compte</button>
        </div>
        <form class="regatta-form" autocomplete="on">
          <label>Pseudo <input name="pseudo" autocomplete="username" maxlength="20" required></label>
          <label>Mot de passe <input name="mdp" type="password" autocomplete="${ins ? 'new-password' : 'current-password'}" maxlength="100" required></label>
          <button type="submit" ${this.busy ? 'disabled' : ''}>${ins ? 'S’inscrire' : 'Se connecter'}</button>
          <p class="regatta-error" role="alert">${esc(this.formError)}</p>
          <p class="muted">${ins ? 'Pseudo de 2 à 20 caractères, mot de passe d’au moins 4. Votre mot de passe est chiffré : personne ne peut le lire.' : 'Entrez le pseudo et le mot de passe choisis à l’inscription.'}</p>
        </form>`;
      el.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((t) =>
        t.addEventListener('click', () => {
          this.mode = t.dataset.mode as typeof this.mode;
          this.formError = '';
          this.renderAccount();
          el.querySelector<HTMLInputElement>('input')?.focus();
        }),
      );
      const form = el.querySelector('form')!;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(form);
        void this.authenticate(String(data.get('pseudo') ?? ''), String(data.get('mdp') ?? ''));
      });
    }
    this.launchButton.disabled = !this.account;
    this.launchHint.textContent = this.account ? 'Le vent passe à 30 km/h du Nord dès le lancement.' : 'Inscrivez-vous ou connectez-vous pour lancer la régate.';
  }

  private async authenticate(pseudo: string, mdp: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.formError = '';
    try {
      this.account = this.mode === 'inscription' ? await register(pseudo, mdp) : await login(pseudo, mdp);
      void this.refreshScores();
    } catch (e) {
      this.formError = e instanceof Error ? e.message : String(e);
    } finally {
      this.busy = false;
      this.renderAccount();
      if (!this.account) {
        const inputs = this.accountEl.querySelectorAll<HTMLInputElement>('input');
        if (inputs[0]) inputs[0].value = pseudo;
        inputs[this.mode === 'connexion' && pseudo ? 1 : 0]?.focus();
      }
    }
  }

  private async refreshScores(): Promise<void> {
    let sc: Scores;
    try {
      sc = await fetchScores(this.account);
    } catch (e) {
      this.scoresEl.innerHTML = `<p class="muted">${esc(e instanceof Error ? e.message : String(e))}</p>`;
      return;
    }
    if (!sc.top.length) {
      this.scoresEl.innerHTML = '<p class="muted">Aucun temps pour l’instant : soyez le premier !</p>';
      return;
    }
    const me = this.account?.pseudo.toLocaleLowerCase('fr');
    const row = (l: Scores['top'][number]): string =>
      `<tr class="${l.pseudo.toLocaleLowerCase('fr') === me ? 'me' : ''}"><td>${l.rang}</td><td>${esc(l.pseudo)}</td><td>${formatRaceTime(l.tempsS)}</td><td>${l.courses}</td></tr>`;
    let rows = sc.top.map(row).join('');
    if (sc.moi && sc.moi.rang > sc.top.length) rows += `<tr class="gap"><td colspan="4">…</td></tr>${row(sc.moi)}`;
    this.scoresEl.innerHTML = `<table><thead><tr><th>#</th><th>Pseudo</th><th>Meilleur temps</th><th>Courses</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="muted">${sc.participants} participant${sc.participants > 1 ? 's' : ''}.</p>`;
  }

  // ------------------------------------------------------------------ course

  private sendResult(timeS: number): void {
    const a = this.account;
    if (!a) {
      this.submit = { kind: 'error', text: 'Non connecté : temps non enregistré.' };
      return;
    }
    this.submit = { kind: 'sending' };
    submitResult(a, timeS).then(
      (r) => {
        this.submit = {
          kind: 'ok',
          text: `Temps enregistré : ${rankText(r.rang)} sur ${r.participants}${r.record ? ' · nouveau record personnel !' : ''}`,
        };
      },
      (e: unknown) => {
        this.submit = { kind: 'error', text: `Temps non enregistré : ${e instanceof Error ? e.message : String(e)}` };
        if (e && typeof e === 'object' && 'status' in e && e.status === 401) {
          this.account = null;
          this.renderAccount();
        }
      },
    );
  }

  private renderBanner(r: Readonly<RegattaState>, s: Readonly<SimState>): void {
    const marks = REGATTA_COURSE.marks;
    let main = '';
    let sub = '';
    let actions = '<button type="button" data-act="abandon">Abandonner</button>';
    let tone = '';
    switch (r.phase) {
      case 'approche':
        main = 'Approchez-vous de la ligne de départ';
        sub = Number.isFinite(r.lineDistance) ? `Ligne à ${Math.round(r.lineDistance)} m · pointillés rouges entre la bouée Sud et le comité` : 'Pointillés rouges entre la bouée Sud et le comité';
        break;
      case 'compte':
        main = `Départ dans <span class="rb-big">${Math.ceil(r.countdownLeft - 1e-6)}</span> s`;
        sub = 'Ne franchissez pas la ligne avant zéro !';
        tone = r.countdownLeft <= 10 ? 'warn' : '';
        break;
      case 'depart':
        main = '<span class="rb-big">Partez !</span>';
        sub = 'Franchissez la ligne d’est en ouest : le chrono démarrera au passage.';
        tone = 'go';
        break;
      case 'course': {
        main = `<span class="rb-big rb-chrono">${formatRaceTime(r.elapsed)}</span>`;
        const m = marks[r.nextMark];
        sub = m
          ? `Prochaine bouée : <b>${m.name}</b> (${r.nextMark + 1}/${marks.length}), à laisser sur tribord, à l’extérieur du parcours`
          : 'Les 3 bouées sont passées : franchissez la ligne d’arrivée d’est en ouest, entre la bouée Sud et le comité !';
        break;
      }
      case 'arrivee': {
        const res = r.result!;
        actions = '<button type="button" data-act="again">Recommencer</button><button type="button" data-act="scores">Tableau des scores</button><button type="button" data-act="close">Fermer</button>';
        if (res.valid) {
          main = `Arrivée ! <span class="rb-big rb-chrono">${formatRaceTime(res.timeS)}</span>`;
          sub = this.submit.kind === 'sending' || this.submit.kind === 'idle' ? 'Envoi du temps au tableau des scores…' : esc(this.submit.text);
          tone = this.submit.kind === 'error' ? 'warn' : 'go';
        } else {
          main = `Arrivée en ${longTime(res.timeS)}, <b>temps non enregistré</b>`;
          sub = `La bouée ${res.missedMark} n’a pas été contournée par l’extérieur du parcours (sens des aiguilles d’une montre).`;
          tone = 'warn';
        }
        break;
      }
      case 'perdue':
        main = '<b>Régate perdue</b>';
        sub = esc(r.lostReason ?? '');
        tone = 'warn';
        actions = '<button type="button" data-act="again">Recommencer</button><button type="button" data-act="close">Fermer</button>';
        break;
    }
    if (s.paused && (r.phase === 'course' || r.phase === 'compte')) sub += ' · <i>en pause</i>';
    const key = `${tone}|${main}|${sub}|${actions}`;
    if (key === this.lastBannerKey) return;
    this.lastBannerKey = key;
    this.banner.dataset.tone = tone;
    this.bannerMain.innerHTML = main;
    this.bannerSub.innerHTML = sub;
    // Boutons recréés seulement quand ils changent (sinon le clic se perd : bouton refait à chaque image).
    if (this.lastActions !== actions) {
      this.lastActions = actions;
      this.bannerActions.innerHTML = actions;
      this.bannerActions.querySelectorAll('button').forEach(noFocus);
    }
  }
}

/** Les boutons ne gardent pas le focus (sinon Espace les « cliquerait » au lieu de mettre en pause). */
function noFocus(b: HTMLButtonElement): void {
  b.tabIndex = -1;
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  b.addEventListener('click', () => b.blur());
}
