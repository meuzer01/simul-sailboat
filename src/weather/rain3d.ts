/**
 * Pluie battante autour de la caméra : des traits fins dessinés en une passe
 * instanciée. Les gouttes sont fixées au monde (elles ne suivent pas la caméra)
 * et repassent de l'autre côté du volume quand elles en sortent. Tout le
 * mouvement est dans le shader ; elles penchent avec le vent réel.
 */
import * as THREE from 'three';
import type { WindSample } from '@/contracts';
import { Rng } from '@/core/rng';

/** Volume de pluie (m) : largeur et profondeur, hauteur. */
const BOX = new THREE.Vector3(64, 34, 64);
const FALL_SPEED = 9;
/** Part du vent prise par les gouttes : entière, la pluie serait presque couchée à 60 km/h. */
const WIND_SHARE = 0.55;

const vertexShader = /* glsl */ `
  attribute vec4 aDrop;      // place dans le volume (0..1), hasard
  uniform vec3 uBox;
  uniform vec3 uCentre;
  uniform vec3 uShift;       // chemin parcouru par la pluie (modulo le volume)
  uniform vec3 uVelocity;    // m/s
  uniform float uPixel;      // taille d'un pixel à 1 m (m)
  varying float vAlpha;
  varying float vAcross;
  void main() {
    vec3 p = aDrop.xyz * uBox + uShift;
    vec3 rel = mod(p - uCentre + 0.5 * uBox, uBox) - 0.5 * uBox;
    vec3 world = uCentre + rel;
    vec3 along = uVelocity * mix(0.035, 0.06, aDrop.w);
    vec3 toEye = cameraPosition - world;
    float dist = length(toEye);
    vec3 side = normalize(cross(along, toEye));
    // Jamais plus fin qu'un pixel (sinon le trait clignote) : on baisse l'opacité à la place.
    float width = max(0.012, uPixel * dist * 1.15);
    vAlpha = mix(0.3, 0.7, aDrop.w) * clamp(0.02 / width, 0.22, 1.0);
    vec3 edge = abs(rel) / (0.5 * uBox);
    vAlpha *= 1.0 - smoothstep(0.8, 1.0, max(edge.x, edge.z));
    vAlpha *= smoothstep(1.2, 4.0, dist);
    vAcross = position.x * 2.0;
    vec3 v = world + along * position.y + side * width * position.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(v, 1.0);
    if (v.y < 0.0) vAlpha = 0.0;
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFlash;
  varying float vAlpha;
  varying float vAcross;
  void main() {
    gl_FragColor = vec4(uColor * (1.0 + 0.5 * uFlash), vAlpha * (1.0 - 0.6 * vAcross * vAcross) * (1.0 + 0.6 * uFlash));
  }
`;

export class Rain3d {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly forward = new THREE.Vector3();

  constructor(rng: Rng, private readonly count: number) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const drops = new Float32Array(count * 4);
    for (let i = 0; i < drops.length; i++) drops[i] = rng.next();
    geo.setAttribute('aDrop', new THREE.InstancedBufferAttribute(drops, 4));
    geo.instanceCount = count;
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uBox: { value: BOX },
        uCentre: { value: new THREE.Vector3() },
        uShift: { value: new THREE.Vector3() },
        uVelocity: { value: new THREE.Vector3(0, -FALL_SPEED, 0) },
        uPixel: { value: 0.001 },
        uColor: { value: new THREE.Vector3(0.8, 0.85, 0.9) },
        uFlash: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.name = 'pluie';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** Force de la pluie : 0..1, en nombre de gouttes. */
  setLevel(level: number): void {
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(this.count * level);
  }

  update(dt: number, wind: Readonly<WindSample>, camera: THREE.PerspectiveCamera, viewHeight: number, flash: number): void {
    const u = this.material.uniforms;
    // Vent monde (x Est, y Nord) → Three (x, z = −Nord), adouci pour que les traits ne tremblent pas.
    const v = u.uVelocity!.value as THREE.Vector3;
    const k = 1 - Math.exp(-dt * 1.5);
    v.x += (wind.velocity.x * WIND_SHARE - v.x) * k;
    v.z += (-wind.velocity.y * WIND_SHARE - v.z) * k;
    const s = (u.uShift!.value as THREE.Vector3).addScaledVector(v, dt);
    s.set(s.x % BOX.x, s.y % BOX.y, s.z % BOX.z);
    // Volume placé devant la caméra : rien n'est gaspillé derrière elle.
    camera.getWorldDirection(this.forward);
    (u.uCentre!.value as THREE.Vector3).copy(camera.position).addScaledVector(this.forward, BOX.x * 0.38);
    u.uPixel!.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, viewHeight);
    u.uFlash!.value = flash;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
