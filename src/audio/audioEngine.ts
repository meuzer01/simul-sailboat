/**
 * MOTEUR SONORE : un seul AudioContext pour tout le jeu (ambiance, orage), une
 * seule coupure de son, un seul limiteur en sortie. Tout est fabriqué dans le
 * navigateur (Web Audio), aucun fichier à télécharger.
 *
 * Les navigateurs n'autorisent le son qu'après un geste du joueur : le moteur
 * s'ouvre tout seul au premier clic, toucher ou touche. Un écran d'accueil peut
 * retarder cette ouverture : `gameAudio().hold()` à son affichage, puis
 * `gameAudio().start()` dans le clic qui lance la partie.
 */
const MUTE_KEY = 'simulboat.son-coupe';
// iOS n'accepte pas « pointerdown » au doigt : c'est « touchend » qui ouvre le son.
const GESTURES = ['pointerdown', 'touchend', 'keydown'] as const;
/** Le limiteur de Web Audio remonte le niveau d'environ 1,7 dB : on le compense. */
const MAKEUP = 0.82;

type Builder = (ctx: AudioContext, out: AudioNode) => void;

/** Limiteur de sortie : transparent en temps normal, il évite la saturation quand tout sonne ensemble. */
export function createLimiter(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.15;
  const output = ctx.createGain();
  output.gain.value = MAKEUP;
  limiter.connect(output);
  return { input: limiter, output };
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly builders = new Set<Builder>();
  private off = readMuted();
  private held = false;

  constructor() {
    // Écoute permanente : iOS peut couper le son (appel, autre application) et attendre un nouveau geste.
    for (const g of GESTURES) window.addEventListener(g, this.onGesture, { capture: true, passive: true });
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  get muted(): boolean {
    return this.off;
  }

  /** Vrai quand le son sort vraiment (geste reçu, son non coupé, onglet visible). */
  get running(): boolean {
    return !this.off && this.ctx?.state === 'running';
  }

  /** `build` crée ses sons dès que le moteur est ouvert (tout de suite s'il l'est déjà). Renvoie de quoi se retirer. */
  onReady(build: Builder): () => void {
    this.builders.add(build);
    if (this.ctx && this.master) build(this.ctx, this.master);
    return () => this.builders.delete(build);
  }

  /** Silence jusqu'au prochain `start()`, même si le joueur clique (écran d'accueil). */
  hold(): void {
    this.held = true;
    void this.ctx?.suspend();
  }

  /** Ouvre le son : à appeler dans un geste du joueur (clic, touchend, touche). */
  start(): void {
    this.held = false;
    if (this.off || typeof AudioContext === 'undefined') return;
    if (!this.ctx) this.open();
    this.resume();
  }

  setMuted(off: boolean): void {
    this.off = off;
    try {
      localStorage.setItem(MUTE_KEY, off ? '1' : '0');
    } catch { /* navigation privée : le choix vaut pour cette partie */ }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(off ? 0 : 1, this.ctx.currentTime, 0.05);
    if (!off) this.start();
    // Son coupé : on arrête aussi les calculs, une fois le fondu terminé.
    else window.setTimeout(() => { if (this.off) void this.ctx?.suspend(); }, 400);
  }

  private open(): void {
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const limiter = createLimiter(ctx);
    this.master.connect(limiter.input);
    limiter.output.connect(ctx.destination);
    for (const build of this.builders) build(ctx, this.master);
  }

  private resume(): void {
    const { ctx } = this;
    if (!ctx || this.off || this.held || document.hidden || ctx.state === 'running') return;
    ctx.resume().catch(() => { /* refusé hors d'un geste : le prochain geste réessaiera */ });
  }

  private readonly onGesture = (): void => {
    if (!this.held && !document.hidden) this.start();
  };

  private readonly onVisibility = (): void => {
    if (document.hidden) void this.ctx?.suspend();
    else this.resume();
  };
}

let shared: AudioEngine | null = null;
/** Le moteur du jeu (créé au premier appel). */
export function gameAudio(): AudioEngine {
  return (shared ??= new AudioEngine());
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}
