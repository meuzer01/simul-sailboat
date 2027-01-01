/**
 * COMPAS DU TÉLÉPHONE : cap du haut de l'appareil (rad, 0 = Nord, sens horaire).
 * - iPhone : `webkitCompassHeading`, après autorisation demandée sur un appui.
 * - Android : évènement `deviceorientationabsolute` ; cap = 360° − alpha.
 * Le Nord magnétique suffit : on ne compare que deux mesures du même compas.
 */
import { degToRad, lerpAngle, wrapAngle2Pi, type Radians } from '@/core/units';

export interface OrientationReading {
  alpha: number | null;
  absolute?: boolean;
  webkitCompassHeading?: number;
  webkitCompassAccuracy?: number;
}

/** Cap en radians, ou null si la mesure n'est pas rattachée au Nord. */
export function headingFromEvent(e: OrientationReading, type: string): Radians | null {
  if (typeof e.webkitCompassHeading === 'number' && !Number.isNaN(e.webkitCompassHeading)) {
    return (e.webkitCompassAccuracy ?? 0) < 0 ? null : degToRad(e.webkitCompassHeading);
  }
  if (e.alpha === null || !(type === 'deviceorientationabsolute' || e.absolute)) return null;
  return wrapAngle2Pi(-degToRad(e.alpha));
}

export type CompassStart = 'ok' | 'refuse' | 'absent';

/** Au-delà, le téléphone n'est plus à plat : en long (°), et en travers, où le bateau peut gîter fort. */
const MAX_PITCH = 40;
const MAX_ROLL = 60;
const POOR_ACCURACY = 25;
const TIMEOUT_MS = 4000;

export class Compass {
  /** Dernière mesure brute. */
  private raw: Radians | null = null;
  private smooth: Radians | null = null;
  flat = true;
  /** Gîte lissée (rad, + = couché sur tribord) : le téléphone est à plat, dans l'axe du bateau. */
  heel: Radians = 0;
  private roll: Radians = 0;
  /** Précision annoncée mauvaise (iPhone seulement). */
  poor = false;
  private listening = false;

  /** À appeler DANS le gestionnaire d'un appui : l'iPhone l'exige. */
  async start(): Promise<CompassStart> {
    const api = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined;
    if (!api) return 'absent';
    if (api.requestPermission) {
      try {
        if ((await api.requestPermission()) !== 'granted') return 'refuse';
      } catch {
        return 'refuse';
      }
    }
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('deviceorientationabsolute', this.onEvent as EventListener);
      window.addEventListener('deviceorientation', this.onEvent as EventListener);
    }
    const limit = performance.now() + TIMEOUT_MS;
    while (this.raw === null && performance.now() < limit) await new Promise((r) => setTimeout(r, 100));
    return this.raw === null ? 'absent' : 'ok';
  }

  private onEvent = (e: DeviceOrientationEvent): void => {
    const h = headingFromEvent(e as OrientationReading, e.type);
    if (h === null) return;
    this.raw = h;
    this.flat = Math.abs(e.beta ?? 0) < MAX_PITCH && Math.abs(e.gamma ?? 0) < MAX_ROLL;
    this.roll = this.flat ? degToRad(e.gamma ?? 0) : 0;
    this.poor = ((e as OrientationReading).webkitCompassAccuracy ?? 0) > POOR_ACCURACY;
  };

  /** Cap lissé, à appeler à chaque image (dt en secondes). */
  update(dt: number): Radians {
    if (this.raw === null) return this.smooth ?? 0;
    // Lent : une vague ou un geste ne doit pas déclencher l'alerte de gîte.
    this.heel += (this.roll - this.heel) * (1 - Math.exp(-dt / 1.5));
    this.smooth = this.smooth === null ? this.raw : wrapAngle2Pi(lerpAngle(this.smooth, this.raw, 1 - Math.exp(-dt / 0.6)));
    return this.smooth;
  }
}
