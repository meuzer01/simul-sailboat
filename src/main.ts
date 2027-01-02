/**
 * Point d'entrée navigateur : assemble simulation, rendu, entrées et UI,
 * puis démarre la boucle. Aucune logique métier ici.
 */
import { Simulation } from '@/sim/simulation';
import { createPresentationModules, createSimModules } from '@/modules';
import { createRenderContext } from '@/render/renderContext';
import { ChaseCamera, PHONE_FRAMING } from '@/render/chaseCamera';
import { CockpitCamera } from '@/render/cockpitCamera';
import { randomSeed } from '@/core/rng';
import { StatsReporter } from '@/stats/statsReporter';
import { hasStartProcedure } from '@/regatta/startProcedure';
import type { BoatState, FrameInfo } from '@/contracts';
import { chooseAmbiance, chooseGhost, chooseWeather, gameSettings } from '@/settings/gameSettings';
import { browserIsPhone } from '@/ui/mobile/phone';
import { Home, homeWanted } from '@/ui/home/home';

/** Page d'accueil (vidéo et scores), affichée tout de suite ; le jeu se charge derrière. */
// Essai en local déjà parti (?depart=…) : pas d'accueil, son bouton « Régate » ouvrirait la course de la semaine.
const started = import.meta.env.DEV && new URLSearchParams(location.search).has('depart');
const home = !started && homeWanted(location.search) ? new Home(document.body) : null;

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  const hud = document.querySelector<HTMLElement>('#hud');
  if (!canvas || !hud) throw new Error('index.html : #scene ou #hud manquant');

  // ?seed=1234 dans l'URL pour rejouer exactement la même situation de départ.
  const seedParam = new URLSearchParams(location.search).get('seed');
  const seed = seedParam !== null ? Number(seedParam) >>> 0 : randomSeed();

  // Choisis dans le back-office (/stats) : jour ou coucher de soleil, météo, voilier fantôme.
  const settings = await gameSettings();
  const ambiance = chooseAmbiance(settings, location.search);
  const sim = new Simulation(createSimModules(seed, chooseGhost(settings, location.search)), seed);
  // Essais en local : départ près d'une place d'amarrage. Absent du site en ligne.
  const depart = new URLSearchParams(location.search).get('depart');
  const vent = new URLSearchParams(location.search).get('vent');
  if (import.meta.env.DEV && depart) (await import('@/sim/trialStart')).trialStart(sim, depart, vent === null ? null : Number(vent));
  const view = createPresentationModules(seed, ambiance, chooseWeather(settings, location.search));
  const ctx = createRenderContext(canvas);

  await view.worldView.attach(ctx);
  await view.boatView.attach(ctx, sim.state.specs);
  view.overlays.forEach((o) => o.attach(ctx, sim.state.specs));
  // Téléphone : interface tactile en portrait, chargée à part. Sur ordinateur, rien ne change.
  const phone = browserIsPhone();
  if (phone) {
    const { createMobileUi } = await import('@/ui/mobile/mobileUi');
    Object.assign(view, createMobileUi(view.ui));
  }
  view.inputs.forEach((i) => i.attach(canvas, sim));
  view.ui.forEach((u) => u.attach(hud, sim));
  // Statistiques anonymes (page /stats) : résumé agrégé de la partie, sans donnée personnelle.
  const stats = new StatsReporter();
  stats.attach(hud, sim);

  // Le pupitre du téléphone réduit la zone de l'image : le rendu reprend sa taille.
  if (phone) window.dispatchEvent(new Event('resize'));

  const camera = new ChaseCamera(ctx, canvas, phone ? PHONE_FRAMING : undefined);
  camera.snapBehind(sim.state.boat);
  // Vue cockpit (touche O) : remplace l'orbite tant que l'option est active.
  const cockpit = new CockpitCamera(ctx, canvas);
  /** Le bateau vient d'être déplacé d'un coup : la caméra le suit, sillage et trace repartent de zéro. */
  const jumped = (): void => {
    camera.snapBehind(sim.state.boat);
    cockpit.recentre();
    view.overlays.forEach((o) => o.reset?.());
  };
  sim.events.on('regatta', (action) => {
    if (action === 'start' && sim.state.regatta && hasStartProcedure(sim.state.regatta.course)) jumped();
  });
  sim.events.on('reset', () => {
    jumped();
    stats.noteReset();
  });

  let renderBoat: BoatState | undefined;
  sim.onFrame((alpha, frameDt, s) => {
    const st = s.state;
    // Pendant la manœuvre automatique, c'est le programme qui tient barre et écoutes.
    if (!st.rescue) view.inputs.forEach((i) => i.update(frameDt, st.controls));
    renderBoat = s.interpolatedBoat(alpha, renderBoat);
    const frame: FrameInfo = { alpha, frameDt, simTime: st.simTime };
    view.worldView.update?.(frame, ctx, st.wind);
    view.boatView.setOptions?.(st.options);
    view.boatView.update(renderBoat, st.telemetry, st.controls, frame);
    view.overlays.forEach((o) => o.update(renderBoat!, st, frame, ctx));
    if (st.options.cockpitView !== cockpit.isActive) {
      if (st.options.cockpitView) cockpit.enter(renderBoat, st.telemetry);
      else {
        cockpit.exit();
        camera.snapBehind(renderBoat);
      }
      camera.setEnabled(!st.options.cockpitView);
    }
    if (cockpit.isActive) cockpit.update(renderBoat, st.telemetry, frameDt, view.ride);
    else camera.update(renderBoat);
    ctx.renderer.render(ctx.scene, ctx.camera);
    view.ui.forEach((u) => u.update(st));
    stats.update(st);
  });
  if (home) {
    // Prépare les shaders pendant que le joueur lit les scores : départ plus fluide.
    void ctx.renderer.compileAsync(ctx.scene, ctx.camera).catch(() => undefined);
    const choice = await home.choice;
    home.close();
    if (choice === 'regate') view.openRegatta();
  }
  sim.loop.start();

  // Accès console pour le débogage : window.simulboat.state
  (window as unknown as { simulboat: Simulation }).simulboat = sim;
  // et window.simulboatScene (scène Three.js) pour inspecter les objets.
  (window as unknown as { simulboatScene: unknown }).simulboatScene = ctx.scene;
  (window as unknown as { simulboatCamera: unknown }).simulboatCamera = ctx.camera;
}

boot().catch((err: unknown) => {
  console.error(err);
  home?.close();
  document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;padding:1em">${String(err)}</pre>`);
});
