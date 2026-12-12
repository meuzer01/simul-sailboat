import { describe, expect, it } from 'vitest';
import { FIRST_265 } from '@/contracts';
import { degToRad, knotsToMs, radToDeg } from '@/core/units';
import { sailAtTwa } from './harness';
import { idealAngleOfAttack, idealSailAngles, NO_GO_HALF_ANGLE_TRUE } from './trimGuide';

describe('trimGuide', () => {
  it("vise l'incidence juste avant le décrochage du penon sous le vent", () => {
    expect(radToDeg(idealAngleOfAttack('main'))).toBeCloseTo(18, 5);
    expect(radToDeg(idealAngleOfAttack('jib'))).toBeCloseTo(17, 5);
  });

  it('retrouve l’angle des voiles quand elles sont déjà bien réglées (travers)', () => {
    // Le banc d'essai règle les voiles à l'incidence visée, sans tenir compte de la dérive :
    // le guide doit tomber à quelques degrés près du réglage réel, du côté sous le vent.
    const r = sailAtTwa(degToRad(90), knotsToMs(10), { alphaJib: idealAngleOfAttack('jib'), alphaMain: idealAngleOfAttack('main'), duration: 40 });
    const g = idealSailAngles(FIRST_265, r.state, r.telemetry);
    for (const id of ['main', 'jib'] as const) {
      expect(Math.sign(g[id].ideal)).toBe(Math.sign(r.state.sailAngles[id]));
      expect(Math.abs(radToDeg(g[id].ideal - r.state.sailAngles[id]))).toBeLessThan(6);
      expect(g[id].cannotFill).toBe(false);
    }
  });

  it('demande de border des voiles trop choquées et de choquer des voiles trop bordées', () => {
    const c = { rudder: 0, sails: { mainSheet: 1, jibSheet: 1, jibFurl: 0, mainReef: 0 } };
    const loose = sailAtTwa(degToRad(60), knotsToMs(10), { alphaJib: null, alphaMain: null, controls: c, duration: 30 });
    const gl = idealSailAngles(FIRST_265, loose.state, loose.telemetry);
    expect(Math.abs(gl.main.ideal)).toBeLessThan(Math.abs(loose.state.sailAngles.main));
    const c2 = { rudder: 0, sails: { mainSheet: 0, jibSheet: 0, jibFurl: 0, mainReef: 0 } };
    const tight = sailAtTwa(degToRad(120), knotsToMs(10), { alphaJib: null, alphaMain: null, controls: c2, duration: 30 });
    const gt = idealSailAngles(FIRST_265, tight.state, tight.telemetry);
    expect(Math.abs(gt.main.ideal)).toBeGreaterThan(Math.abs(tight.state.sailAngles.main) + degToRad(20));
  });

  it('la zone vent debout correspond au meilleur près du modèle (VMG)', () => {
    const vmg = (twa: number): number => {
      const r = sailAtTwa(degToRad(twa), knotsToMs(10), { alphaJib: idealAngleOfAttack('jib'), alphaMain: idealAngleOfAttack('main'), duration: 50 });
      return r.meanSpeed * Math.cos(degToRad(twa));
    };
    const at = radToDeg(NO_GO_HALF_ANGLE_TRUE);
    // Au bord de la zone, on est à moins de 5 % du meilleur VMG ; 15° plus près, on perd nettement.
    const best = Math.max(vmg(36), vmg(40), vmg(44), vmg(48));
    expect(vmg(at)).toBeGreaterThan(0.95 * best);
    expect(vmg(at - 15)).toBeLessThan(0.97 * best);
  });
});
