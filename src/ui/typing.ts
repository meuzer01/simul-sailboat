/** Vrai si la touche est tapée dans un champ de saisie (pseudo, mot de passe…) : le bateau ne doit pas réagir. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target.isContentEditable;
}
