/**
 * Détection d'un téléphone (demande de fab) : il reçoit l'interface tactile
 * (mobileUi.ts) à la place du clavier et des panneaux de l'ordinateur.
 */

export interface DeviceHints {
  userAgent: string;
  /** Pointeur principal grossier (doigt). */
  coarsePointer: boolean;
  /** Plus petit côté de l'écran (px CSS). */
  shortSide: number;
  /** Paramètre ?mobile=1 (forcer) ou ?mobile=0 (ignorer), pour tester. */
  force?: string | null;
}

const PHONE_UA = /iPhone|iPod|Windows Phone|Android.+Mobile|Mobile.+Firefox|BlackBerry|Opera Mini|IEMobile|\bMobi\b/i;

/** Vrai pour un téléphone ; une tablette ou un ordinateur répond faux. */
export function isPhone(h: DeviceHints): boolean {
  if (h.force === '1') return true;
  if (h.force === '0') return false;
  if (/iPad|Tablet/i.test(h.userAgent)) return false;
  if (PHONE_UA.test(h.userAgent)) return true;
  // Navigateur qui masque son type d'appareil : écran tactile et petit.
  return h.coarsePointer && h.shortSide > 0 && h.shortSide < 600;
}

export function browserIsPhone(): boolean {
  return isPhone({
    userAgent: navigator.userAgent,
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    shortSide: Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0),
    force: new URLSearchParams(location.search).get('mobile'),
  });
}
