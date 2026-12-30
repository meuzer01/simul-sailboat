/**
 * Ruban posé à plat sur l'eau, le long d'une polyligne (repère monde x Est,
 * y Nord). Largeur en mètres, élargie avec la distance à la caméra pour rester
 * lisible de loin. Opacité par point (effacement), pointillés optionnels.
 */
import * as THREE from 'three';
import { SEA_GLSL, stormSea } from '@/sea/stormSea';

const vertexShader = /* glsl */ `
  attribute vec2 aPerp;
  attribute float aSide;
  attribute float aAlpha;
  attribute float aDist;
  uniform float uWidth;
  uniform float uWidthRef;
  varying float vAlpha;
  varying float vSide;
  varying float vDist;
  ${SEA_GLSL}
  void main() {
    vec3 c = position;
    float camD = distance(cameraPosition, c);
    float w = uWidth * max(1.0, camD / uWidthRef);
    vec3 p = c + vec3(aPerp.x, 0.0, aPerp.y) * (aSide * 0.5 * w);
    p.y += seaHeight(p.xz);
    vAlpha = aAlpha;
    vSide = aSide;
    vDist = aDist;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uDash;
  varying float vAlpha;
  varying float vSide;
  varying float vDist;
  void main() {
    float a = vAlpha * smoothstep(1.0, 0.55, abs(vSide));
    if (uDash > 0.0 && fract(vDist / uDash) > 0.6) discard;
    if (a < 0.01) discard;
    gl_FragColor = vec4(uColor, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface RibbonOptions {
  capacity: number;
  color: number;
  /** Largeur (m) jusqu'à `widthRef` m de la caméra. */
  width: number;
  widthRef?: number;
  /** Période des pointillés (m), 0 = trait plein. */
  dash?: number;
  /** Altitude au-dessus de l'eau (m). */
  height: number;
}

export class Ribbon {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly pos: Float32Array;
  private readonly perp: Float32Array;
  private readonly alpha: Float32Array;
  private readonly dist: Float32Array;

  constructor(private readonly opts: RibbonOptions) {
    const n = opts.capacity;
    this.pos = new Float32Array(n * 2 * 3);
    this.perp = new Float32Array(n * 2 * 2);
    this.alpha = new Float32Array(n * 2);
    this.dist = new Float32Array(n * 2);
    const side = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
    }
    const index: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    this.geo.setIndex(index);
    this.geo.setAttribute('position', dyn(this.pos, 3));
    this.geo.setAttribute('aPerp', dyn(this.perp, 2));
    this.geo.setAttribute('aAlpha', dyn(this.alpha, 1));
    this.geo.setAttribute('aDist', dyn(this.dist, 1));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setDrawRange(0, 0);
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uColor: { value: new THREE.Color().setHex(opts.color, THREE.SRGBColorSpace) },
        uWidth: { value: opts.width },
        uWidthRef: { value: opts.widthRef ?? 40 },
        uDash: { value: opts.dash ?? 0 },
        ...stormSea.uniforms,
      },
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /**
   * Met à jour le ruban : `count` points (xs, ys en repère monde), opacité par point.
   */
  set(xs: ArrayLike<number>, ys: ArrayLike<number>, alphas: ArrayLike<number>, count: number): void {
    const n = Math.min(count, this.opts.capacity);
    let d = 0;
    for (let i = 0; i < n; i++) {
      const x = xs[i]!;
      const y = ys[i]!;
      const ip = Math.max(0, i - 1);
      const inx = Math.min(n - 1, i + 1);
      // Tangente en Three (x, z = −y) ; perpendiculaire dans le plan horizontal.
      let tx = xs[inx]! - xs[ip]!;
      let tz = -(ys[inx]! - ys[ip]!);
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      if (i > 0) d += Math.hypot(x - xs[i - 1]!, y - ys[i - 1]!);
      for (let s = 0; s < 2; s++) {
        const v = i * 2 + s;
        this.pos.set([x, this.opts.height, -y], v * 3);
        this.perp[v * 2] = -tz;
        this.perp[v * 2 + 1] = tx;
        this.alpha[v] = alphas[i]!;
        this.dist[v] = d;
      }
    }
    for (const name of ['position', 'aPerp', 'aAlpha', 'aDist']) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * 2 * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
  }

  set visible(v: boolean) {
    this.mesh.visible = v;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}

function dyn(arr: Float32Array, size: number): THREE.BufferAttribute {
  const a = new THREE.BufferAttribute(arr, size);
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}
