/** Textes et choix de l'accueil (logique pure, testée) : quelle course montrer, écarts, dates. */
import type { Scores } from '@/regatta/api';
import { formatRaceTime } from '@/regatta/regatta';

/** Dernière course terminée (la semaine d'avant) ; null pendant la toute première semaine. */
export function lastFinishedWeek(s: Scores): number | null {
  const n = s.challenge.semaine - 1;
  return n >= 0 ? n : null;
}

/** Tableau montré à l'arrivée (demande de fab) : la course de la semaine dès qu'un temps existe, sinon la dernière terminée. */
export function firstView(current: Scores): 'semaine' | 'course' {
  return current.top.length > 0 ? 'semaine' : 'course';
}

/** Écart au premier, au dixième : « +4,2 s », « +1:08,6 » ; vide pour le premier. */
export function gapText(timeS: number, bestS: number): string {
  const tenths = Math.round(timeS * 10) - Math.round(bestS * 10);
  if (tenths <= 0) return '';
  if (tenths < 600) return `+${Math.floor(tenths / 10)},${tenths % 10} s`;
  return `+${formatRaceTime(tenths / 10)}`;
}

/** « du 21 au 27 décembre », « du 28 décembre au 3 janvier » (heure de Paris ; fin = lundi 4 h, exclu). */
export function weekRange(debut: string | null, fin: string): string {
  if (!debut) return '';
  const day = (d: Date, o: Intl.DateTimeFormatOptions): string => d.toLocaleDateString('fr-FR', { ...o, timeZone: 'Europe/Paris' });
  const a = new Date(debut);
  const b = new Date(new Date(fin).getTime() - 24 * 3600_000);
  const full: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' };
  const sameMonth = day(a, { month: 'long' }) === day(b, { month: 'long' });
  return `du ${day(a, sameMonth ? { day: 'numeric' } : full)} au ${day(b, full)}`;
}
