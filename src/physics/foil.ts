/**
 * Profils portants : voiles (dans l'air), quille et safran (dans l'eau).
 *
 * Un même modèle simple sert partout, pour rester explicable :
 *  - écoulement ATTACHÉ (petite incidence) : la portance monte avec l'incidence
 *    jusqu'au maximum CLmax, atteint à l'angle de décrochage ;
 *    traînée = traînée de forme + traînée induite (∝ CL²) ;
 *  - écoulement DÉCROCHÉ (grande incidence) : l'effort devient perpendiculaire
 *    au profil, comme une plaque plane (CN ≈ 1,2 à 90°) : beaucoup de traînée,
 *    peu de portance. C'est ainsi qu'une voile « pousse » au vent arrière.
 *  - entre les deux, raccord progressif sur `stallBlend`.
 *
 * Repère bateau : x = avant, y = tribord (vu de dessus, z vers le bas).
 */
import type { Radians } from '@/core/units';
import { clamp } from '@/core/units';

export interface FoilParams {
  /** Coefficient de portance maximal (écoulement attaché). */
  clMax: number;
  /** Incidence du maximum de portance (rad). */
  alphaStall: Radians;
  /** Largeur de la zone de transition vers le décrochage complet (rad). */
  stallBlend: Radians;
  /** Traînée de forme à incidence nulle. */
  cd0: number;
  /** Coefficient de traînée induite : CDi = k·CL². */
  inducedK: number;
  /** Coefficient d'effort normal en plaque plane (décroché), à 90°. */
  cn90: number;
}

export interface FoilCoefficients {
  cl: number;
  cd: number;
  /** 0 = attaché, 1 = complètement décroché. */
  stall: number;
}

/** Coefficients pour une incidence en valeur absolue a ∈ [0, π]. CL ≥ 0. */
export function foilCoefficients(a: Radians, p: FoilParams): FoilCoefficients {
  a = Math.min(Math.abs(a), Math.PI);
  // Au-delà de 90°, le profil travaille « à l'envers » : symétrie autour de 90°.
  const aEff = a > Math.PI / 2 ? Math.PI - a : a;

  const clAtt = aEff <= p.alphaStall ? p.clMax * Math.sin((Math.PI / 2) * (aEff / p.alphaStall)) : p.clMax;
  const cdAtt = p.cd0 + p.inducedK * clAtt * clAtt;

  // Décroché : effort normal au profil, de CN(stall) vers cn90.
  const cnStall = Math.hypot(p.clMax, p.cd0 + p.inducedK * p.clMax * p.clMax);
  const t90 = clamp((aEff - p.alphaStall) / (Math.PI / 2 - p.alphaStall), 0, 1);
  const cn = cnStall + (p.cn90 - cnStall) * t90;
  const clSep = cn * Math.cos(aEff);
  const cdSep = cn * Math.sin(aEff) + p.cd0;

  const stall = smoothstep(p.alphaStall, p.alphaStall + p.stallBlend, aEff);
  return {
    cl: clAtt + (clSep - clAtt) * stall,
    cd: cdAtt + (cdSep - cdAtt) * stall,
    stall,
  };
}

export interface FoilForce {
  /** Effort dans le repère bateau (N). */
  fx: number;
  fy: number;
  lift: number;
  drag: number;
  /** Incidence signée (rad, ]-π, π]) entre la corde et l'écoulement. */
  alpha: Radians;
  stall: number;
}

/**
 * Effort aérodynamique ou hydrodynamique sur un profil.
 * @param flowX,flowY vitesse du fluide PAR RAPPORT au profil, repère bateau (m/s)
 * @param chordAngle orientation de la corde, du bord d'attaque vers le bord de fuite,
 *   mesurée depuis l'ARRIÈRE du bateau (0 = profil dans l'axe, + = bord de fuite à tribord)
 * @param alphaShift réduction d'incidence (rad, ≥ 0), ex. déviation du vent par le génois
 */
export function foilForce(
  flowX: number,
  flowY: number,
  chordAngle: Radians,
  rho: number,
  area: number,
  p: FoilParams,
  alphaShift = 0,
): FoilForce {
  const speed = Math.hypot(flowX, flowY);
  if (speed < 1e-6 || area <= 0) return { fx: 0, fy: 0, lift: 0, drag: 0, alpha: 0, stall: 0 };
  const wx = flowX / speed;
  const wy = flowY / speed;
  // Corde : vers l'arrière, tournée de chordAngle vers tribord.
  const cx = -Math.cos(chordAngle);
  const cy = Math.sin(chordAngle);
  const alpha = Math.atan2(cx * wy - cy * wx, cx * wx + cy * wy);
  const sign = alpha >= 0 ? 1 : -1;
  const aEff = Math.max(0, Math.abs(alpha) - alphaShift);
  const c = foilCoefficients(aEff, p);
  const q = 0.5 * rho * speed * speed * area;
  const lift = q * c.cl;
  const drag = q * c.cd;
  // Portance ⟂ écoulement, du côté qui s'oppose à l'incidence ; traînée dans le sens de l'écoulement.
  // Au-delà de 90° d'incidence, la portance change de côté (profil à l'envers).
  const liftSign = Math.abs(alpha) > Math.PI / 2 ? -sign : sign;
  const nx = -wy * liftSign;
  const ny = wx * liftSign;
  return {
    fx: nx * lift + wx * drag,
    fy: ny * lift + wy * drag,
    lift,
    drag,
    alpha,
    stall: c.stall,
  };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
