import type { Advice, Pedagogy } from '@/contracts';

/** BOUCHON : un seul message d'accueil. */
export class SilentPedagogy implements Pedagogy {
  evaluate(): Advice[] {
    return [
      {
        id: 'socle-bienvenue',
        severity: 'info',
        topic: 'general',
        message: 'Socle du simulateur : la physique et les conseils arrivent dans les prochains lots.',
      },
    ];
  }
}
