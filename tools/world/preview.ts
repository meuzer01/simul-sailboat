/**
 * Aperçu de l'univers seul, caméra libre (développement uniquement, non
 * inclus dans le build) : npm run dev puis /tools/world/preview.html
 *
 * Paramètres d'URL (repère monde, m) : ?cam=x,y,alt&look=x,y,alt&wind=deg,ms
 *   ex. ?cam=-90,380,4&look=-400,600,0  (sortie du port, vers le nord-ouest)
 * Souris : orbite autour du point visé, molette : zoom.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createRenderContext } from '@/render/renderContext';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { ForetOrientView } from '@/world/view/foretOrientView';
import { windFromToVector } from '@/core/frame';
import { degToRad } from '@/core/units';

const params = new URLSearchParams(location.search);
const vec = (s: string | null, d: number[]): number[] => (s ? s.split(',').map(Number) : d);
const [cx, cy, ch] = vec(params.get('cam'), [-90, 300, 6]) as [number, number, number];
const [lx, ly, lh] = vec(params.get('look'), [-600, 900, 0]) as [number, number, number];
const [wd, ws] = vec(params.get('wind'), [0, 3]) as [number, number];

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const ctx = createRenderContext(canvas);
const lake = getForetOrientLake();
const view = new ForetOrientView(lake);
view.attach(ctx);
// Diagnostic : ?nofog, ?noenv, ?noshadow.
if (params.has('nofog')) ctx.scene.fog = null;
if (params.has('noenv')) ctx.scene.environment = null;
if (params.has('noshadow')) ctx.renderer.shadowMap.enabled = false;
ctx.camera.position.set(cx, ch, -cy);
const controls = new OrbitControls(ctx.camera, canvas);
controls.target.set(lx, lh, -ly);
controls.update();

const wind = { from: degToRad(wd), speed: ws, velocity: windFromToVector(degToRad(wd), ws) };
const hud = document.querySelector<HTMLElement>('#hud')!;
let last = performance.now();
let frames = 0;
let acc = 0;
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  controls.update();
  view.update({ alpha: 0, frameDt: dt, simTime: now / 1000 }, ctx, wind);
  ctx.renderer.render(ctx.scene, ctx.camera);
  frames++;
  acc += dt;
  if (acc > 1) {
    const p = ctx.camera.position;
    const depth = lake.depthAt({ x: p.x, y: -p.z });
    hud.textContent = `${Math.round(frames / acc)} img/s · ${ctx.renderer.info.render.triangles} triangles · caméra (${p.x.toFixed(0)}, ${(-p.z).toFixed(0)}) fond ${depth.toFixed(1)} m · abri ${(lake.windShelter({ x: p.x, y: -p.z }, wind.from) * 100).toFixed(0)} %`;
    frames = 0;
    acc = 0;
  }
  requestAnimationFrame(tick);
}
// ?fixed : pas de boucle temps réel ; window.step(dt, cam, look) avance d'un pas
// exact puis rend (enregistrement image par image d'une séquence fluide).
if (params.has('fixed')) {
  (window as unknown as { step: (dt: number, cam: number[], look: number[]) => void }).step = (dt, cam, look) => {
    ctx.camera.position.set(cam[0]!, cam[2]!, -cam[1]!);
    controls.target.set(look[0]!, look[2]!, -look[1]!);
    controls.update();
    view.update({ alpha: 0, frameDt: dt, simTime: 0 }, ctx, wind);
    ctx.renderer.render(ctx.scene, ctx.camera);
  };
} else {
  requestAnimationFrame(tick);
}
(window as unknown as { previewReady: boolean }).previewReady = true;
