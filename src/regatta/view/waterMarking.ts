/** Marquages posés à plat sur l'eau pour la régate : pointillés d'une ligne ou d'une porte, mots, flèches de sens. */
import * as THREE from 'three';
import { rideOnSea } from '@/sea/stormSea';
import { worldToThree, type Vec2 } from '@/core/frame';

const DASH = 3;
const GAP = 2;
const LINE_WIDTH = 1.6;
export const WATER_Y = 0.14;

/** Angle (rad) autour de la verticale qui aligne l'axe x local sur a → b : (cos, sin) en (Est, Nord). */
export const yawOf = (a: Vec2, b: Vec2): number => Math.atan2(b.y - a.y, b.x - a.x);

/** Pointillés de a à b. */
export function dashedLine(a: Vec2, b: Vec2, color: number): THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const mat = rideOnSea(new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false }));
  const geo = new THREE.PlaneGeometry(DASH, LINE_WIDTH).rotateX(-Math.PI / 2);
  const n = Math.floor((len + GAP) / (DASH + GAP));
  const used = n * DASH + (n - 1) * GAP;
  const dashes = new THREE.InstancedMesh(geo, mat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawOf(a, b));
  const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < n; i++) {
    const d = (len - used) / 2 + i * (DASH + GAP) + DASH / 2;
    const p = worldToThree({ x: a.x + ux * d, y: a.y + uy * d }, WATER_Y);
    dashes.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q, one));
  }
  dashes.renderOrder = 2;
  return dashes;
}

/** Mot en lettres blanches bordées de `stroke`, pour une texture 4:1. */
export function wordTexture(word: string, stroke = 'rgba(150, 0, 0, 0.95)'): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.font = `900 ${Math.round(H * 0.78)}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 22;
  c.strokeStyle = stroke;
  c.strokeText(word.toUpperCase(), W / 2, H / 2 + 6);
  c.fillStyle = '#ffffff';
  c.fillText(word.toUpperCase(), W / 2, H / 2 + 6);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Plaque de w × h m à plat sur l'eau, à `offset` m du milieu de a-b, du côté DROIT de
 * a → b (d'où l'on arrive ; négatif : de l'autre côté). Le haut de l'image pointe dans
 * le sens de franchissement : lisible en approchant.
 */
export function waterPlate(a: Vec2, b: Vec2, offset: number, w: number, h: number, map: THREE.Texture | null, color = 0xffffff): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const yaw = yawOf(a, b);
  const mat = rideOnSea(new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false, toneMapped: false }));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h, Math.ceil(w / 1.5), Math.ceil(h / 1.5)).rotateX(-Math.PI / 2), mat);
  const p = worldToThree({ x: (a.x + b.x) / 2 + Math.sin(yaw) * offset, y: (a.y + b.y) / 2 - Math.cos(yaw) * offset }, WATER_Y);
  mesh.position.set(p.x, p.y, p.z);
  mesh.rotation.y = yaw;
  mesh.renderOrder = 2;
  return mesh;
}

/** Grande flèche pleine (blanche bordée de `stroke`), pointe vers le haut de l'image. */
export function arrowTexture(stroke: string): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const c = canvas.getContext('2d')!;
  c.beginPath();
  for (const [x, y] of [[128, 18], [232, 128], [168, 128], [168, 238], [88, 238], [88, 128], [24, 128]] as const) c.lineTo(x, y);
  c.closePath();
  c.lineJoin = 'round';
  c.lineWidth = 20;
  c.strokeStyle = stroke;
  c.stroke();
  c.fillStyle = '#ffffff';
  c.fill();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
