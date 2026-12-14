import { describe, expect, it } from 'vitest';
import { isPhone } from './phone';

const desk = { coarsePointer: false, shortSide: 900 };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36';
const ANDROID_TAB = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 Chrome/120.0 Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15';

describe('isPhone', () => {
  it('reconnaît les téléphones', () => {
    expect(isPhone({ userAgent: IPHONE, coarsePointer: true, shortSide: 390 })).toBe(true);
    expect(isPhone({ userAgent: ANDROID, coarsePointer: true, shortSide: 412 })).toBe(true);
  });
  it('laisse passer ordinateurs et tablettes', () => {
    expect(isPhone({ userAgent: MAC, ...desk })).toBe(false);
    expect(isPhone({ userAgent: ANDROID_TAB, coarsePointer: true, shortSide: 800 })).toBe(false);
    // iPad récent : se présente comme un Mac, écran tactile mais grand.
    expect(isPhone({ userAgent: MAC, coarsePointer: true, shortSide: 820 })).toBe(false);
  });
  it('petit écran tactile sans indice dans le user agent', () => {
    expect(isPhone({ userAgent: MAC, coarsePointer: true, shortSide: 390 })).toBe(true);
  });
  it('?mobile=1 / ?mobile=0 forcent le résultat', () => {
    expect(isPhone({ userAgent: MAC, ...desk, force: '1' })).toBe(true);
    expect(isPhone({ userAgent: IPHONE, coarsePointer: true, shortSide: 390, force: '0' })).toBe(false);
  });
});
