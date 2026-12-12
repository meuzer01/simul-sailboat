import type { Advice, Pedagogy } from '@/contracts';

/** BOUCHON : un seul message d'accueil. */
export class SilentPedagogy implements Pedagogy {
  evaluate(): Advice[] {
    return [
      {
        id: 'socle-bienvenue',
        severity: 'info',
        topic: 'general',
        message: 'Version de travail : les conseils de réglage arrivent dans le prochain lot.',
      },
    ];
  }
}
