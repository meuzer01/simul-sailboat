/**
 * Polaires RÉELLES du Bénéteau First 265 (nœuds), d'après keelindex.com
 * (https://www.keelindex.com/boat/first-265-beneteau/performance).
 * Clé : force du vent réel (nœuds) → angle du vent réel (degrés) → vitesse (nœuds).
 * Référence du modèle physique avant le facteur de vitesse du simulateur.
 */
export const FIRST_265_POLAR: Record<number, Record<number, number>> = {
  6: { 52: 4.3, 60: 4.5, 75: 4.6, 90: 4.6, 110: 4.7, 120: 4.5, 135: 4.0, 150: 3.5 },
  10: { 52: 5.6, 60: 5.8, 75: 6.0, 90: 6.2, 110: 6.2, 120: 6.2, 135: 5.9, 150: 5.3 },
  14: { 52: 6.2, 60: 6.3, 75: 6.5, 90: 6.6, 110: 6.9, 120: 6.9, 135: 6.7, 150: 6.4 },
  20: { 52: 6.2, 60: 6.5, 75: 6.8, 90: 7.1, 110: 7.6, 120: 7.9, 135: 7.8, 150: 7.4 },
};

/**
 * Polaires du SIMULATEUR (nœuds) : vitesses atteintes par le modèle avec un
 * réglage parfait, depuis que fab a demandé un bateau plus vif (≈ 9 nds max au
 * lieu de 6,6). Mesurées avec `bestSpeedAtTwa` (harness.ts) ; à régénérer si
 * `params.ts` change (le test « polaires du simulateur » le signale).
 */
export const SIM_POLAR: Record<number, Record<number, number>> = {
  6: { 52: 5.0, 60: 5.4, 75: 5.8, 90: 5.8, 110: 5.3, 120: 4.9, 135: 4.2, 150: 3.5 },
  10: { 52: 7.0, 60: 7.2, 75: 7.5, 90: 7.6, 110: 7.3, 120: 7.1, 135: 6.5, 150: 5.7 },
  14: { 52: 7.7, 60: 8.0, 75: 8.3, 90: 8.4, 110: 8.3, 120: 8.2, 135: 7.7, 150: 7.1 },
  20: { 52: 8.3, 60: 8.6, 75: 8.9, 90: 9.2, 110: 9.3, 120: 9.2, 135: 8.9, 150: 8.4 },
};

type Polar = Record<number, Record<number, number>>;

/**
 * Vitesse cible (nœuds) par interpolation bilinéaire, bornée aux valeurs du tableau.
 * Par défaut, la polaire du SIMULATEUR (ce que le joueur peut réellement atteindre).
 */
export function polarSpeedKnots(twsKnots: number, twaDeg: number, polar: Polar = SIM_POLAR): number {
  const ws = Object.keys(polar).map(Number).sort((a, b) => a - b);
  const a = Math.min(Math.abs(twaDeg), 180);
  const rowAt = (tws: number): number => {
    const row = polar[tws]!;
    const as = Object.keys(row).map(Number).sort((x, y) => x - y);
    if (a <= as[0]!) return row[as[0]!]! * Math.max(0, (a - 30) / (as[0]! - 30)); // ~0 face au vent
    if (a >= as[as.length - 1]!) return row[as[as.length - 1]!]!;
    for (let i = 0; i < as.length - 1; i++) {
      const a0 = as[i]!;
      const a1 = as[i + 1]!;
      if (a <= a1) return row[a0]! + ((row[a1]! - row[a0]!) * (a - a0)) / (a1 - a0);
    }
    return 0;
  };
  if (twsKnots <= ws[0]!) return (rowAt(ws[0]!) * twsKnots) / ws[0]!;
  if (twsKnots >= ws[ws.length - 1]!) return rowAt(ws[ws.length - 1]!);
  for (let i = 0; i < ws.length - 1; i++) {
    const w0 = ws[i]!;
    const w1 = ws[i + 1]!;
    if (twsKnots <= w1) return rowAt(w0) + ((rowAt(w1) - rowAt(w0)) * (twsKnots - w0)) / (w1 - w0);
  }
  return 0;
}
