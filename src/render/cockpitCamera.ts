import * as THREE from 'three';
import type { BoatState, BoatTelemetry, RenderContext } from '@/contracts';
import { bearingToThreeYaw, worldToThree } from '@/core/frame';
import { clamp } from '@/core/units';
import { b3 } from '@/boat/coords';
import { deckZ, sToX } from '@/boat/hullShape';

/** Eau plate : le bateau ne bouge pas dans les vagues. */
const STILL = { heave: 0, pitch: 0, roll: 0 };

/**
 * Vue cockpit : les yeux du barreur, assis au vent sur le pont, la barre franche
 * en main. On tourne la tête en faisant glisser la souris (les flèches restent à
 * la barre), la molette zoome (pour lire les penons), le double-clic recentre.
 *
 * Confort : la caméra est solidaire du bateau en position (gîte complète), mais
 * l'horizon ne suit qu'une partie de la gîte et avec retard, comme un barreur qui
 * compense avec la tête. Le passage d'un bord à l'autre au virement est glissé.
 */
export class CockpitCamera {
  /** Position assise du barreur (repère bateau, s depuis le tableau arrière). */
  static readonly SEAT_S = 0.95;
  static readonly SEAT_HALF_WIDTH = 0.95;
  /** Hauteur des yeux au-dessus du pont, assis. */
  static readonly EYE_HEIGHT = 0.85;
  /** Part de la gîte transmise à l'horizon (0 = horizon fixe, 1 = solidaire du bateau). */
  static readonly HEEL_FOLLOW = 0.55;
  /** Part du tangage dans les vagues transmise au regard. */
  static readonly PITCH_FOLLOW = 0.4;
  static readonly FOV = 62;
  static readonly MIN_FOV = 22;
  static readonly MAX_FOV = 80;
  /**
   * Regard par défaut : un peu vers le haut et sous le vent, pour avoir les penons
   * du génois (le long du guindant, de 2 à 7 m au-dessus du pont) au milieu de l'écran.
   */
  static readonly DEFAULT_PITCH = 0.22;
  static readonly DEFAULT_LEEWARD_YAW = 0.2;
  /** Plan de coupe proche : assez court pour ne pas trancher la barre et les hiloires. */
  static readonly NEAR = 0.12;

  /** Tête tournée par la souris, en plus du regard par défaut : + = vers tribord / vers le haut. */
  private yaw = 0;
  private pitch = CockpitCamera.DEFAULT_PITCH;
  private fov = CockpitCamera.FOV;
  /** −1 bâbord, +1 tribord ; glisse de l'un à l'autre au virement. */
  private side = 1;
  private targetSide = 1;
  private shownHeel = 0;
  private active = false;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private savedNear = 0.5;
  private savedFov = 55;

  private readonly boatQ = new THREE.Quaternion();
  private readonly viewQ = new THREE.Quaternion();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly eye = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  private readonly Y = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly ctx: RenderContext,
    private readonly dom: HTMLElement,
  ) {
    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('dblclick', this.onDblClick);
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Passe en vue cockpit : assis au vent, regard vers l'avant et les penons du génois. */
  enter(boat: Readonly<BoatState>, telemetry: Readonly<BoatTelemetry>): void {
    if (this.active) return;
    this.active = true;
    const cam = this.ctx.camera;
    this.savedNear = cam.near;
    this.savedFov = cam.fov;
    cam.near = CockpitCamera.NEAR;
    this.recentre();
    this.targetSide = this.side = windwardSide(telemetry.apparentWindAngle, this.side);
    this.shownHeel = boat.heel * CockpitCamera.HEEL_FOLLOW;
    this.dom.style.cursor = 'grab';
  }

  /** Revient à la vue orbitale : rend les réglages de la caméra. */
  exit(): void {
    if (!this.active) return;
    this.active = false;
    this.dragging = false;
    const cam = this.ctx.camera;
    cam.near = this.savedNear;
    cam.fov = this.savedFov;
    cam.updateProjectionMatrix();
    this.dom.style.cursor = '';
  }

  /** Regard par défaut (devant, vers les penons du génois), zoom par défaut. */
  recentre(): void {
    this.yaw = 0;
    this.pitch = CockpitCamera.DEFAULT_PITCH;
    this.fov = CockpitCamera.FOV;
  }

  update(boat: Readonly<BoatState>, telemetry: Readonly<BoatTelemetry>, frameDt: number, ride: Readonly<{ heave: number; pitch: number; roll: number }> = STILL): void {
    if (!this.active) return;
    const dt = clamp(frameDt, 0, 0.1);
    const C = CockpitCamera;

    // Le barreur s'assoit au vent ; il change de bord quand le vent apparent passe franchement de l'autre côté.
    this.targetSide = windwardSide(telemetry.apparentWindAngle, this.targetSide);
    this.side += (this.targetSide - this.side) * (1 - Math.exp(-dt / 0.6));
    // L'horizon suit une partie de la gîte, avec un peu de retard.
    this.shownHeel += (boat.heel * C.HEEL_FOLLOW - this.shownHeel) * (1 - Math.exp(-dt / 0.35));

    // Orientation du bateau dans la scène (comme First265View : cap puis gîte).
    this.boatQ.setFromEuler(this.e.set(ride.pitch, bearingToThreeYaw(boat.heading), -boat.heel - ride.roll, 'YXZ'));

    // Position des yeux : solidaire du bateau (gîte complète).
    const y = this.side * C.SEAT_HALF_WIDTH;
    b3(sToX(C.SEAT_S), y, deckZ(C.SEAT_S, Math.abs(y)) + C.EYE_HEIGHT, this.eye);
    this.eye.applyQuaternion(this.boatQ);
    const p = worldToThree(boat.position);
    const cam = this.ctx.camera;
    cam.position.set(p.x + this.eye.x, p.y + ride.heave + this.eye.y, p.z + this.eye.z);

    // Regard : cap du bateau, gîte atténuée, puis tête (lacet autour de la verticale du bateau, puis tangage).
    this.viewQ.setFromEuler(this.e.set(ride.pitch * C.PITCH_FOLLOW, bearingToThreeYaw(boat.heading), -this.shownHeel, 'YXZ'));
    // Le regard par défaut glisse sous le vent avec le barreur quand il change de bord.
    this.tmpQ.setFromAxisAngle(this.Y, -(this.yaw - this.side * C.DEFAULT_LEEWARD_YAW));
    this.viewQ.multiply(this.tmpQ);
    this.tmpQ.setFromEuler(this.e.set(this.pitch, 0, 0));
    this.viewQ.multiply(this.tmpQ);
    cam.quaternion.copy(this.viewQ);

    if (cam.fov !== this.fov) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }

  dispose(): void {
    this.dom.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    this.dom.removeEventListener('wheel', this.onWheel);
    this.dom.removeEventListener('dblclick', this.onDblClick);
  }

  // -------------------------------------------------------------------------

  private onDown = (ev: PointerEvent): void => {
    if (!this.active || ev.button !== 0) return;
    this.dragging = true;
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
    this.dom.style.cursor = 'grabbing';
  };

  private onMove = (ev: PointerEvent): void => {
    if (!this.active || !this.dragging) return;
    // Sensibilité proportionnelle au champ de vision : zoomé, la tête bouge plus finement.
    const k = (THREE.MathUtils.degToRad(this.fov) / Math.max(1, this.dom.clientHeight)) * 1.1;
    // On « attrape » le paysage : glisser vers la droite fait tourner la tête vers la gauche.
    this.yaw = wrap(this.yaw - (ev.clientX - this.lastX) * k);
    this.pitch = clamp(this.pitch + (ev.clientY - this.lastY) * k, -1.2, 1.5);
    this.lastX = ev.clientX;
    this.lastY = ev.clientY;
  };

  private onUp = (): void => {
    if (!this.dragging) return;
    this.dragging = false;
    if (this.active) this.dom.style.cursor = 'grab';
  };

  private onWheel = (ev: WheelEvent): void => {
    if (!this.active) return;
    ev.preventDefault();
    this.fov = clamp(this.fov * Math.exp(ev.deltaY * 0.001), CockpitCamera.MIN_FOV, CockpitCamera.MAX_FOV);
  };

  private onDblClick = (): void => {
    if (this.active) this.recentre();
  };
}

/** Bord au vent (+1 tribord, −1 bâbord), avec hystérésis autour du vent debout / vent arrière. */
export function windwardSide(apparentWindAngle: number, current: number): number {
  const s = Math.sin(apparentWindAngle);
  if (s > 0.25) return 1;
  if (s < -0.25) return -1;
  return current >= 0 ? 1 : -1;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
