/**
 * Occupation du sol autour du lac (eau, terrain découvert, forêt), décodée à
 * partir des données générées par tools/world/extract_lake.py.
 */
import type { Vec2 } from '@/core/frame';
import { LANDCOVER } from './data/landcover';

export const Cover = { Water: 0, Open: 1, Forest: 2 } as const;
export type Cover = (typeof Cover)[keyof typeof Cover];

export interface LandcoverGrid {
  readonly originX: number;
  readonly originY: number;
  readonly cell: number;
  readonly width: number;
  readonly height: number;
  /** Une valeur Cover par maille, lignes du Sud au Nord. */
  readonly data: Uint8Array;
  /** Classe en p ; hors de la carte : terrain découvert. */
  at(p: Vec2): Cover;
}

export function decodeLandcover(src: typeof LANDCOVER = LANDCOVER): LandcoverGrid {
  const data = new Uint8Array(src.width * src.height);
  const re = /([WOF])([0-9a-z]+)/g;
  let i = 0;
  for (const m of src.rle.matchAll(re)) {
    const v = m[1] === 'W' ? Cover.Water : m[1] === 'F' ? Cover.Forest : Cover.Open;
    const n = parseInt(m[2]!, 36);
    data.fill(v, i, i + n);
    i += n;
  }
  if (i !== data.length) throw new Error(`landcover : ${i} mailles décodées, ${data.length} attendues`);
  const { originX, originY, cell, width, height } = src;
  return {
    originX,
    originY,
    cell,
    width,
    height,
    data,
    at(p: Vec2): Cover {
      const ci = Math.floor((p.x - originX) / cell);
      const cj = Math.floor((p.y - originY) / cell);
      if (ci < 0 || cj < 0 || ci >= width || cj >= height) return Cover.Open;
      return data[cj * width + ci] as Cover;
    },
  };
}
