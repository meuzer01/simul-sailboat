import { describe, expect, it } from 'vitest';
import { SimulationLoop } from './loop';

function make(opts = {}) {
  const steps: number[] = [];
  const alphas: number[] = [];
  const loop = new SimulationLoop({ fixedUpdate: (dt) => steps.push(dt), render: (a) => alphas.push(a) }, { fixedDt: 0.01, ...opts });
  return { loop, steps, alphas };
}

describe('SimulationLoop', () => {
  it('exécute des pas fixes indépendants de la cadence d\'affichage', () => {
    const { loop, steps } = make();
    for (let i = 0; i < 100; i++) loop.tick(1 / 60);
    expect(steps.every((d) => d === 0.01)).toBe(true);
    expect(loop.simTime).toBeCloseTo(100 / 60, 1);
  });

  it('donne un alpha d\'interpolation dans [0, 1[', () => {
    const { loop, alphas } = make();
    for (let i = 0; i < 50; i++) loop.tick(0.0137);
    expect(alphas.every((a) => a >= 0 && a < 1)).toBe(true);
  });

  it('borne le nombre de pas par image', () => {
    const { loop } = make({ maxStepsPerFrame: 4, maxFrameDt: 10 });
    expect(loop.tick(5)).toBe(4);
  });

  it('ne fait rien en pause, sauf un pas demandé', () => {
    const { loop, steps } = make();
    loop.timeScale = 0;
    loop.tick(1);
    expect(steps.length).toBe(0);
    loop.stepOnce();
    loop.tick(0.016);
    expect(steps.length).toBe(1);
  });
});
