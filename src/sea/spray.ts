/**
 * Gerbes d'eau de l'étrave. Chaque goutte est lancée une fois (point, vitesse, heure) et
 * tout son vol est calculé dans le shader : le processeur ne travaille qu'au moment du choc.
 */
import * as THREE from 'three';
import { degToRad } from '@/core/units';
import { FOAM_WHITE } from '@/fx/wakeFoam';

const vertexShader = /* glsl */ `
  attribute vec3 aVelocity;
  attribute vec4 aLife;        // heure du lancer, durée, taille, opacité
  uniform float uTime;
  uniform float uScale;
  uniform vec2 uWind;          // x, z (m/s)
  varying float vAlpha;
  void main() {
    float t = uTime - aLife.x;
    float u = t / aLife.y;
    if (u < 0.0 || u >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
    // Freinée par l'air, emportée par le vent, puis elle retombe.
    float drag = (1.0 - exp(-0.8 * t)) / 0.8;
    vec3 p = position + aVelocity * drag;
    p.xz += uWind * 0.6 * (t - drag);
    p.y -= 4.0 * t * t;
    vAlpha = aLife.w * smoothstep(0.0, 0.05, u) * (1.0 - smoothstep(0.35, 1.0, u));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = min(aLife.z * (0.6 + 1.5 * u) * uScale / max(-mv.z, 0.4), 220.0);
    gl_Position = projectionMatrix * mv;
  }
`;
const fragmentShader = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    gl_FragColor = vec4(${FOAM_WHITE} * 0.85, vAlpha * (1.0 - r) * (1.0 - 0.4 * r));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Spray {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly geo = new THREE.BufferGeometry();
  private readonly attrs: THREE.BufferAttribute[];
  private next = 0;
  private time = 0;
  private lastLaunch = -10;

  constructor(private readonly count: number) {
    const attr = (size: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
    this.attrs = [attr(3), attr(3), attr(4)];
    (this.attrs[2]!.array as Float32Array).fill(-1e3);
    this.geo.setAttribute('position', this.attrs[0]!);
    this.geo.setAttribute('aVelocity', this.attrs[1]!);
    this.geo.setAttribute('aLife', this.attrs[2]!);
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uScale: { value: 600 }, uWind: { value: new THREE.Vector2() } },
    });
    this.points = new THREE.Points(this.geo, this.material);
    this.points.name = 'embruns';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false;
  }

  launch(p: THREE.Vector3, v: THREE.Vector3, size: number, life: number, alpha: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    this.attrs[0]!.setXYZ(i, p.x, p.y, p.z);
    this.attrs[1]!.setXYZ(i, v.x, v.y, v.z);
    this.attrs[2]!.setXYZW(i, this.time, life, size, alpha);
    this.lastLaunch = this.time;
    for (const a of this.attrs) a.needsUpdate = true;
  }

  update(dt: number, wind: { x: number; z: number }, camera: THREE.PerspectiveCamera, viewHeight: number): void {
    this.time += dt;
    this.points.visible = this.time - this.lastLaunch < 4;
    const u = this.material.uniforms;
    u.uTime!.value = this.time;
    u.uScale!.value = viewHeight / (2 * Math.tan(degToRad(camera.fov) / 2));
    (u.uWind!.value as THREE.Vector2).set(wind.x, wind.z);
  }

  dispose(): void {
    this.points.removeFromParent();
    this.geo.dispose();
    this.material.dispose();
  }
}
