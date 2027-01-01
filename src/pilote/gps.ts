/**
 * VITESSE DU BATEAU par le GPS du téléphone. La position sert seulement à ce calcul :
 * elle n'est ni enregistrée ni envoyée.
 */
import { degToRad, type MetersPerSecond, type Seconds } from '@/core/units';

export interface Fix {
  /** Instant (s). */
  time: Seconds;
  latitude: number;
  longitude: number;
  /** Précision de la position (m). */
  accuracy: number;
  /** Vitesse donnée par le GPS (m/s), absente sur certains téléphones. */
  speed: number | null;
}

const EARTH_RADIUS = 6_371_000;
/** Sans vitesse fournie, on mesure le chemin parcouru sur cette durée. */
const WINDOW = 12;
const MIN_SPAN = 6;
const MAX_ACCURACY = 20;
/** Au-delà, la dernière mesure est trop vieille pour être affichée. */
const STALE = 10;
const SMOOTHING = 0.4;

export class SpeedEstimator {
  private fixes: Fix[] = [];
  private value: MetersPerSecond | null = null;
  private last = -Infinity;
  private lastFix = -Infinity;

  add(fix: Fix): void {
    // GPS perdu un moment : on repart de zéro.
    if (fix.time - this.lastFix > STALE) {
      this.value = null;
      this.fixes = [];
    }
    this.lastFix = fix.time;
    if (fix.accuracy <= MAX_ACCURACY) this.fixes.push(fix);
    this.fixes = this.fixes.filter((f) => fix.time - f.time <= WINDOW);
    const measured = fix.speed !== null && fix.speed >= 0 ? fix.speed : this.fromPositions();
    if (measured === null) return;
    this.last = fix.time;
    this.value = this.value === null ? measured : this.value + (measured - this.value) * SMOOTHING;
  }

  at(time: Seconds): MetersPerSecond | null {
    return time - this.last > STALE ? null : this.value;
  }

  private fromPositions(): number | null {
    const a = this.fixes[0];
    const b = this.fixes[this.fixes.length - 1];
    if (!a || !b || b.time - a.time < MIN_SPAN) return null;
    const north = degToRad(b.latitude - a.latitude) * EARTH_RADIUS;
    const east = degToRad(b.longitude - a.longitude) * EARTH_RADIUS * Math.cos(degToRad(a.latitude));
    return Math.hypot(north, east) / (b.time - a.time);
  }
}

export class Gps {
  /** Faux si l'utilisateur a refusé ou si le téléphone n'a pas de GPS. */
  available = false;
  private estimator = new SpeedEstimator();
  private watch: number | null = null;

  /** Le téléphone demande l'autorisation ; un refus n'empêche pas le reste de marcher. */
  start(): void {
    if (this.watch !== null || !navigator.geolocation) return;
    this.available = true;
    this.watch = navigator.geolocation.watchPosition(
      (p) => this.estimator.add({ time: performance.now() / 1000, latitude: p.coords.latitude, longitude: p.coords.longitude, accuracy: p.coords.accuracy, speed: p.coords.speed }),
      (e) => {
        if (e.code !== e.PERMISSION_DENIED) return;
        this.available = false;
        if (this.watch !== null) navigator.geolocation.clearWatch(this.watch);
        this.watch = null;
      },
      { enableHighAccuracy: true, maximumAge: 1000 },
    );
  }

  speed(): MetersPerSecond | null {
    return this.estimator.at(performance.now() / 1000);
  }
}
