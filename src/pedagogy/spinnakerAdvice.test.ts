import { describe, expect, it } from 'vitest';
import { defaultControls, emptyTelemetry, type SpinnakerTelemetry } from '@/contracts';
import { degToRad, kmhToMs } from '@/core/units';
import { spinnakerAdvice } from './spinnakerAdvice';

const good: SpinnakerTelemetry = { idealSheet: 0.5, idealGuy: 0.5, sheetError: 0, poleError: 0, tooClose: false, collapsed: false, force: 1000 };
const id = (twa: number, kmh: number, spi?: Partial<SpinnakerTelemetry>, heel = 0): string | null => {
  const controls = defaultControls();
  if (spi) controls.sails.spinnaker = { up: true, sheet: 0.5, guy: 0.5 };
  const telemetry = { ...emptyTelemetry(), trueWindAngle: degToRad(twa), ...(spi ? { spinnaker: { ...good, ...spi } } : {}) };
  const boat = { spinnaker: { hoist: 1 } } as never;
  return spinnakerAdvice({ telemetry, controls, boat }, kmhToMs(kmh), degToRad(heel))?.id ?? null;
};

describe('conseils de spi', () => {
  it('propose de l’envoyer au portant par vent maniable seulement', () => {
    expect(id(150, 20)).toBe('spi-envoyer');
    expect(id(90, 20)).toBeNull();
    expect(id(150, 45)).toBeNull();
  });
  it('sécurité avant réglage', () => {
    expect(id(150, 45, { sheetError: 0.3 })).toBe('spi-vent-fort');
    expect(id(80, 20, { tooClose: true })).toBe('spi-trop-pres');
    expect(id(110, 30, { poleError: 0.5 }, 30)).toBe('spi-gite');
  });
  it('règle l’écoute, puis le tangon', () => {
    expect(id(140, 20, { collapsed: true, sheetError: 0.3 })).toBe('spi-degonfle');
    expect(id(140, 20, { sheetError: 0.15 })).toBe('spi-border');
    expect(id(140, 20, { poleError: -0.3 })).toBe('spi-tangon-reculer');
    expect(id(140, 20, { sheetError: -0.4 })).toBe('spi-choquer');
    expect(id(140, 20, {})).toBe('spi-regle');
  });
});
