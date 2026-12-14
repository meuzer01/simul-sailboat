/**
 * Détection d'un téléphone (demande de fab) : le simulateur se pilote au
 * clavier ; pour l'instant, il n'est pas jouable sur téléphone. Sur téléphone, on montre
 * seulement le voilier qui navigue, avec une fenêtre qui l'explique.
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

/** Grande fenêtre au milieu de l'écran, par-dessus le voilier qui navigue. */
export function showPhoneNotice(root: HTMLElement): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'phone-notice';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.innerHTML = `
    <div class="phone-card">
      <div class="phone-icon" aria-hidden="true">💻</div>
      <h1>Désolé&nbsp;!</h1>
      <p>Simul Sailboat n'est <b>pas encore jouable sur téléphone</b>.</p>
      <p>Pour l'instant, il faut un <b>ordinateur</b>&nbsp;: le voilier se pilote au clavier.</p>
      <p class="small">Revenez sur <b>simulboat.fmeuzeret.mmi-troyes.fr</b> depuis un ordinateur
      pour apprendre à régler vos voiles.</p>
    </div>`;
  root.appendChild(backdrop);
  return backdrop;
}
