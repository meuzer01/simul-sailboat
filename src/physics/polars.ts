/**
 * Polaires de référence du Bénéteau First 265 (nœuds), d'après keelindex.com
 * (https://www.keelindex.com/boat/first-265-beneteau/performance).
 * Clé : force du vent réel (nœuds) → angle du vent réel (degrés) → vitesse (nœuds).
 * Servent au calage du modèle et aux tests ; la pédagogie peut s'en servir pour
 * dire « tu es à 90 % de la vitesse cible ».
 */
export const FIRST_265_POLAR: Record<number, Record<number, number>> = {
  6: { 52: 4.3, 60: 4.5, 75: 4.6, 90: 4.6, 110: 4.7, 120: 4.5, 135: 4.0, 150: 3.5 },
  10: { 52: 5.6, 60: 5.8, 75: 6.0, 90: 6.2, 110: 6.2, 120: 6.2, 135: 5.9, 150: 5.3 },
  14: { 52: 6.2, 60: 6.3, 75: 6.5, 90: 6.6, 110: 6.9, 120: 6.9, 135: 6.7, 150: 6.4 },
  20: { 52: 6.2, 60: 6.5, 75: 6.8, 90: 7.1, 110: 7.6, 120: 7.9, 135: 7.8, 150: 7.4 },
};

/** Vitesse cible (nœuds) par interpolation bilinéaire, bornée aux valeurs du tableau. */
export function polarSpeedKnots(twsKnots: number, twaDeg: number): number {
  const ws = Object.keys(FIRST_265_POLAR).map(Number).sort((a, b) => a - b);
  const a = Math.min(Math.abs(twaDeg), 180);
  const rowAt = (tws: number): number => {
    const row = FIRST_265_POLAR[tws]!;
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
