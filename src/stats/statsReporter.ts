/**
 * Envoi des statistiques anonymes au serveur (voir summary.ts pour les règles).
 * Invisible dans le jeu : ce calque d'UI ne dessine rien.
 *
 *  - au chargement : POST /api/stats/start (une « partie lancée ») ;
 *  - toutes les 2 minutes : résumé cumulé (si la page est fermée brutalement,
 *    on garde au moins le dernier) ;
 *  - quand la page est cachée ou fermée : résumé final via sendBeacon.
 *
 * Désactivé avec ?stats=0 dans l'URL. Les erreurs réseau sont ignorées :
 * les statistiques ne doivent jamais gêner le jeu.
 */
import { browserIsPhone } from '@/ui/mobile/phone';
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { msToKmh, radToDeg } from '@/core/units';
import { StatsRecorder } from './recorder';
import { STATS_API } from './api';
import { savedAccount } from '@/regatta/api';
import { newSessionId, STATS_VERSION, type StatsStart, type StatsUpdate } from './summary';

const PERIOD_MS = 120_000;
const WIND_CHANGE_GAP_MS = 3000;
/** Au-delà, une image est un trou (onglet en arrière-plan, débogueur…) : non comptée. */
const MAX_FRAME_S = 0.5;

export class StatsReporter implements UiLayer {
  private readonly id = newSessionId();
  private readonly recorder = new StatsRecorder();
  private started = false;
  private enabled = true;
  private lastFrame = 0;
  private lastSent = 0;
  private lastWindKey = '';
  private lastWindChange = -Infinity;

  attach(_root: HTMLElement, _commands: CommandSink): void {
    this.enabled = new URLSearchParams(location.search).get('stats') !== '0';
    if (!this.enabled) return;
    const flush = (): void => {
      if (document.visibilityState === 'hidden') this.send(true);
    };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', () => this.send(true));
  }

  update(state: Readonly<SimState>): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (!this.started) {
      this.started = true;
      this.lastFrame = now;
      this.lastSent = now;
      this.lastWindKey = windKey(state);
      const start: StatsStart = {
        id: this.id,
        v: STATS_VERSION,
        windKmh: Math.round(msToKmh(state.windSettings.meanSpeed)),
        windFromDeg: Math.round(((radToDeg(state.windSettings.meanFrom) % 360) + 360) % 360),
        jeton: savedAccount()?.jeton,
        mobile: browserIsPhone() || undefined,
      };
      post('start', start, false);
      return;
    }
    const dt = (now - this.lastFrame) / 1000;
    this.lastFrame = now;
    if (dt <= MAX_FRAME_S) this.recorder.sample(state, dt);
    const wk = windKey(state);
    if (wk !== this.lastWindKey) {
      this.lastWindKey = wk;
      // Un glissement du curseur de vent = un seul changement.
      if (now - this.lastWindChange > WIND_CHANGE_GAP_MS) this.recorder.noteWindChange();
      this.lastWindChange = now;
    }
    if (now - this.lastSent > PERIOD_MS) this.send(false);
  }

  /** Appelé par main.ts à chaque réinitialisation du bateau. */
  noteReset(): void {
    this.recorder.noteReset();
  }

  private send(final: boolean): void {
    if (!this.started) return;
    this.lastSent = performance.now();
    const body: StatsUpdate = { id: this.id, v: STATS_VERSION, final, jeton: savedAccount()?.jeton, summary: this.recorder.summary() };
    post('update', body, final);
  }
}

function windKey(s: Readonly<SimState>): string {
  const w = s.windSettings;
  return `${w.meanSpeed.toFixed(2)}|${w.meanFrom.toFixed(3)}|${w.gustiness.toFixed(2)}`;
}

function post(kind: 'start' | 'update', body: unknown, beacon: boolean): void {
  const url = `${STATS_API}/${kind}`;
  const json = JSON.stringify(body);
  try {
    // text/plain : pas de requête préalable CORS, accepté tel quel par sendBeacon.
    if (beacon && navigator.sendBeacon?.(url, new Blob([json], { type: 'text/plain' }))) return;
    void fetch(url, { method: 'POST', body: json, headers: { 'Content-Type': 'text/plain' }, keepalive: true }).catch(() => {});
  } catch {
    /* jamais bloquant */
  }
}
