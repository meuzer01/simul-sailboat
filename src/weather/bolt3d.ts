/** Trait de foudre : une ligne brisée avec quelques branches, redessinée à chaque éclair. */
import * as THREE from 'three';
import type { Rng } from '@/core/rng';
import type { Strike } from './storm';

/** Base des nuages (m) : la foudre part de là. */
const CLOUD_BASE = 950;

const vertexShader = /* glsl */ `
  attribute float aAcross;
  varying float vAcross;
  void main() {
    vAcross = aAcross;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
// Cœur blanc très fin et halo bleuté.
const fragmentShader = /* glsl */ `
  uniform float uLevel;
  varying float vAcross;
  void main() {
    float x = abs(vAcross);
    float core = 1.0 - smoothstep(0.10, 0.22, x);
    float halo = pow(1.0 - x, 2.5) * 0.45;
    gl_FragColor = vec4(mix(vec3(0.62, 0.70, 1.0), vec3(1.0), core), min(1.0, (core + halo) * uLevel * 1.4));
  }
`;

export class Bolt3d {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(private readonly rng: Rng) {
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uLevel: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.name = 'foudre';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = -1; // derrière les voiles, le gréement et la pluie
  }

  /** Dessine une nouvelle foudre à la distance et dans la direction voulues, vue depuis `eye`. */
  strike(s: Readonly<Strike>, eye: Readonly<THREE.Vector3>): void {
    // Plan face à la caméra : x = en travers (m), y = altitude.
    const pos: number[] = [];
    const across: number[] = [];
    const path = (x: number, y: number, yEnd: number, drift: number, width: number, depth: number): void => {
      const step = CLOUD_BASE / 26;
      while (y > yEnd) {
        const ny = Math.max(yEnd, y - step * this.rng.range(0.6, 1.4));
        const nx = x + drift * (y - ny) + this.rng.range(-0.55, 0.55) * step;
        const len = Math.hypot(nx - x, ny - y) || 1;
        const px = (-(ny - y) / len) * width;
        const py = ((nx - x) / len) * width;
        pos.push(x - px, y - py, 0, x + px, y + py, 0, nx + px, ny + py, 0, x - px, y - py, 0, nx + px, ny + py, 0, nx - px, ny - py, 0);
        across.push(-1, 1, 1, -1, 1, -1);
        x = nx;
        y = ny;
        width *= 0.985;
        if (depth < 2 && this.rng.next() < 0.16) {
          const side = this.rng.next() < 0.5 ? -1 : 1;
          path(x, y, Math.max(0, y - CLOUD_BASE * this.rng.range(0.12, 0.35)), side * this.rng.range(0.5, 1.2), width * 0.5, depth + 1);
        }
      }
    };
    path(0, CLOUD_BASE, 0, this.rng.range(-0.18, 0.18), s.distance * 0.006, 0);
    this.mesh.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aAcross', new THREE.Float32BufferAttribute(across, 1));
    this.mesh.geometry = geo;
    this.mesh.position.set(eye.x + Math.sin(s.azimuth) * s.distance, 0, eye.z - Math.cos(s.azimuth) * s.distance);
    this.mesh.rotation.y = -s.azimuth;
  }

  setLevel(level: number): void {
    this.mesh.visible = level > 0;
    this.material.uniforms.uLevel!.value = level;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
