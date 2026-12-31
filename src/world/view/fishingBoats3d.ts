/**
 * Rendu des bateaux de pêche au mouillage : petite barque à moteur hors-bord
 * avec un pêcheur et sa canne. Une géométrie fusionnée (couleurs par sommet)
 * par variante de couleur → un seul appel de dessin par bateau.
 * Les bateaux sont immobiles ; ils se balancent juste un peu sur le clapot.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bearingToThreeYaw, worldToThree } from '@/core/frame';
import type { Ambiance } from '@/settings/gameSettings';
import type { FishingBoat } from '../fishingBoats';
import { sunDirection } from './sky3d';

/**
 * Contact barque/eau : eau assombrie autour de la coque, ombre portée décalée à
 * l'opposé du soleil, ménisque clair et petites rides le long du bordé.
 * Plan local (x tribord, z arrière), coordonnées en mètres pour une barque de 5 m.
 */
const contactVertex = /* glsl */ `
  varying vec2 vLocal;
  void main() {
    vLocal = vec2(-position.z, position.x); // x avant, y tribord
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const contactFragment = /* glsl */ `
  uniform float uTime;
  uniform float uPhase;
  uniform vec2 uShadowOff; // décalage de l'ombre portée (repère local)
  varying vec2 vLocal;
  float hullDist(vec2 q) {
    // Ellipse effilée vers l'étrave : demi-longueur 2,5 m, demi-largeur 0,9 m.
    float taper = 1.0 - 0.35 * smoothstep(0.0, 2.5, q.x);
    vec2 e = vec2(q.x / 2.5, q.y / (0.9 * taper));
    return (length(e) - 1.0) * 0.9;
  }
  void main() {
    float d = hullDist(vLocal);
    float ds = hullDist(vLocal - uShadowOff);
    float shadow = (1.0 - smoothstep(-0.2, 0.6, ds)) * 0.5;
    float ao = (1.0 - smoothstep(-0.05, 1.3, d)) * 0.4;
    float rip = pow(0.5 + 0.5 * sin(d * 7.0 - uTime * 2.0 + uPhase), 10.0) * (1.0 - smoothstep(0.05, 1.2, d)) * 0.25;
    float wet = (1.0 - smoothstep(0.0, 0.09, abs(d - 0.02))) * 0.5;
    float dark = max(ao, shadow) * step(-0.12, d);
    float light = (wet + rip) * step(-0.05, d);
    float a = clamp(dark + light, 0.0, 0.85);
    if (a < 0.005) discard;
    vec3 col = mix(vec3(0.01, 0.035, 0.06), vec3(2.6, 2.75, 2.9), clamp(light / (dark + light + 1e-4), 0.0, 1.0));
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const HULL_COLORS = [0xf2f2ee, 0x2f6b4f, 0x2c4f86, 0xb8402f];
const JACKET_COLORS = [0xe8742a, 0x3d7d3a, 0xe0c23a, 0x2f5fa8];
const INSIDE = 0xd9d4c6;
const WOOD = 0x9a7350;
const ENGINE = 0x2a2c30;
const SKIN = 0xd7a789;
const ROD = 0x222222;

/** Bateau comité de la régate : barque blanche sans pêcheurs, le commissaire s'y tient debout (regatta/view/committeeView.ts). */
export const COMMITTEE_VARIANT = 4;

/** Longueur de référence du modèle (m) ; chaque bateau est mis à l'échelle de sa longueur. */
const REF_LENGTH = 5;
const REF_BEAM = 1.9;

export class FishingBoatsView {
  readonly group = new THREE.Group();
  private readonly items: { obj: THREE.Object3D; phase: number }[] = [];
  private readonly contacts: THREE.ShaderMaterial[] = [];
  /** Plaque de contact avec l'eau de chaque barque (même rang que `items`). */
  private readonly contactMeshes: THREE.Mesh[] = [];
  private readonly contactGeo = new THREE.PlaneGeometry(4.2, 7.5).rotateX(-Math.PI / 2);
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.75,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  constructor(boats: readonly FishingBoat[], ambiance: Ambiance = 'jour') {
    this.group.name = 'bateaux-de-peche';
    for (let v = 0; v <= COMMITTEE_VARIANT; v++) this.geometries.push(buildBoatGeometry(v));
    boats.forEach((b, i) => {
      const mesh = new THREE.Mesh(this.geometries[b.variant % this.geometries.length], this.material);
      mesh.castShadow = true;
      mesh.name = `peche-${i}`;
      const p = worldToThree(b.position, 0);
      mesh.position.set(p.x, 0, p.z);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = bearingToThreeYaw(b.heading);
      mesh.scale.setScalar(b.length / REF_LENGTH);
      this.group.add(mesh);
      this.items.push({ obj: mesh, phase: i * 1.7 });

      // Ombre et contact avec l'eau, posés à plat sous la barque.
      const yaw = bearingToThreeYaw(b.heading);
      const sun = sunDirection(ambiance);
      // Ombre portée à l'opposé du soleil, longueur ≈ hauteur (0,8 m) / tan(élévation),
      // bornée pour rester sur la plaque quand le soleil est bas.
      const len = Math.min(1.2, 0.8 / Math.tan(Math.asin(sun.y)));
      const sx = -sun.x;
      const sz = -sun.z;
      const hl = Math.hypot(sx, sz) || 1;
      // Repère local : avant = (−sin yaw, −cos yaw), tribord = (cos yaw, −sin yaw) en (x, z) Three.
      const fwd = (sx * -Math.sin(yaw) + sz * -Math.cos(yaw)) / hl;
      const stb = (sx * Math.cos(yaw) + sz * -Math.sin(yaw)) / hl;
      const scale = b.length / REF_LENGTH;
      const mat = new THREE.ShaderMaterial({
        vertexShader: contactVertex,
        fragmentShader: contactFragment,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: i * 1.7 },
          uShadowOff: { value: new THREE.Vector2((fwd * len) / scale, (stb * len) / scale) },
        },
      });
      this.contacts.push(mat);
      const contact = new THREE.Mesh(this.contactGeo, mat);
      contact.name = `contact-peche-${i}`;
      contact.position.set(p.x, 0.02, p.z);
      contact.rotation.y = yaw;
      contact.scale.setScalar(scale);
      contact.renderOrder = 0;
      this.group.add(contact);
      this.contactMeshes.push(contact);
    });
  }

  /** Objets d'une barque (coque, puis contact avec l'eau), pour l'animation de naufrage. */
  objectsFor(index: number): THREE.Object3D[] {
    const item = this.items[index];
    const contact = this.contactMeshes[index];
    return item && contact ? [item.obj, contact] : [];
  }

  /** Léger roulis/tangage sur le clapot (temps réel, purement décoratif). */
  update(time: number): void {
    for (const m of this.contacts) m.uniforms.uTime!.value = time;
    for (const { obj, phase } of this.items) {
      obj.position.y = 0.03 * Math.sin(time * 1.3 + phase);
      obj.rotation.x = 0.02 * Math.sin(time * 1.1 + phase * 0.7);
      obj.rotation.z = 0.035 * Math.sin(time * 0.9 + phase * 1.3);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.geometries.forEach((g) => g.dispose());
    this.material.dispose();
    this.contactGeo.dispose();
    this.contacts.forEach((m) => m.dispose());
  }
}

/** Barque complète, avant vers −Z, flottaison à y = 0. */
function buildBoatGeometry(variant: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const L = REF_LENGTH;
  const B = REF_BEAM;
  const add = (g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): void => {
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    parts.push(colorize(g, color));
  };

  parts.push(colorize(buildHull(L, B), HULL_COLORS[variant % 4]!));
  add(new THREE.BoxGeometry(B * 0.7, 0.04, L * 0.62), INSIDE, 0, -0.05, 0.1); // plancher
  add(new THREE.BoxGeometry(B * 0.86, 0.05, 0.28), WOOD, 0, 0.26, -0.3); // banc avant
  add(new THREE.BoxGeometry(B * 0.9, 0.05, 0.3), WOOD, 0, 0.26, L * 0.28); // banc arrière
  // Moteur hors-bord sur le tableau arrière.
  add(new THREE.BoxGeometry(0.34, 0.42, 0.42), ENGINE, 0, 0.62, L / 2 + 0.16);
  add(new THREE.BoxGeometry(0.1, 0.75, 0.14), ENGINE, 0, 0.1, L / 2 + 0.22);
  const merge = (): THREE.BufferGeometry => {
    const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
    parts.forEach((g) => g.dispose());
    if (!merged) throw new Error('fusion de la barque impossible');
    merged.computeBoundingSphere();
    return merged;
  };
  if (variant === COMMITTEE_VARIANT) return merge();
  // Pêcheur assis sur le banc arrière, tourné vers tribord.
  const jacket = JACKET_COLORS[(variant + 1) % 4]!;
  add(new THREE.CylinderGeometry(0.17, 0.22, 0.58, 8), jacket, 0.05, 0.58, L * 0.28);
  add(new THREE.SphereGeometry(0.12, 10, 8), SKIN, 0.05, 0.98, L * 0.28);
  add(new THREE.CylinderGeometry(0.13, 0.13, 0.07, 10), jacket, 0.05, 1.08, L * 0.28);
  // Bras tendus vers la canne.
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 6), jacket, 0.28, 0.7, L * 0.28 - 0.05, 0, 0, Math.PI / 2.6);
  // Canne : du pêcheur vers le large, inclinée.
  const rod = new THREE.CylinderGeometry(0.012, 0.02, 3, 5).translate(0, 1.5, 0);
  add(rod, ROD, 0.42, 0.62, L * 0.28 - 0.05, 0, 0, -Math.PI / 3.2);
  // Second pêcheur à l'avant pour une barque sur deux.
  if (variant % 2 === 0) {
    const j2 = JACKET_COLORS[(variant + 2) % 4]!;
    add(new THREE.CylinderGeometry(0.16, 0.2, 0.55, 8), j2, -0.05, 0.56, -0.3);
    add(new THREE.SphereGeometry(0.11, 10, 8), SKIN, -0.05, 0.94, -0.3);
    const rod2 = new THREE.CylinderGeometry(0.012, 0.02, 2.6, 5).translate(0, 1.3, 0);
    add(rod2, ROD, -0.35, 0.6, -0.4, 0, 0, Math.PI / 3);
  }
  return merge();
}

/** Coque ouverte : sections en U de l'arrière (z = +L/2) à l'étrave (z = −L/2). */
function buildHull(L: number, B: number): THREE.BufferGeometry {
  const N = 12;
  const sections: THREE.Vector3[][] = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N; // 0 = arrière, 1 = étrave
    const z = L / 2 - s * L;
    const width = s <= 0.45 ? 0.9 + 0.1 * (s / 0.45) : Math.sqrt(Math.max(0, 1 - ((s - 0.45) / 0.55) ** 2));
    const hb = (B / 2) * Math.max(width, 0.02);
    const yg = 0.45 + 0.2 * s ** 3; // tonture qui remonte à l'avant
    const yk = -0.28 + 0.5 * s ** 4; // quille qui remonte vers l'étrave
    sections.push([
      new THREE.Vector3(-hb, yg, z),
      new THREE.Vector3(-hb * 0.82, yk + 0.12, z),
      new THREE.Vector3(0, yk, z),
      new THREE.Vector3(hb * 0.82, yk + 0.12, z),
      new THREE.Vector3(hb, yg, z),
    ]);
  }
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => {
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  };
  for (let i = 0; i < N; i++) {
    const a = sections[i]!;
    const b = sections[i + 1]!;
    for (let k = 0; k < 4; k++) {
      tri(a[k]!, a[k + 1]!, b[k]!);
      tri(a[k + 1]!, b[k + 1]!, b[k]!);
    }
  }
  // Tableau arrière.
  const t = sections[0]!;
  for (let k = 1; k < 4; k++) tri(t[0]!, t[k + 1]!, t[k]!);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function colorize(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  geo.deleteAttribute('uv');
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const c = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const n = geo.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
