import { dataUrl, fetchCachedJson } from '../../lib/view-types.ts';

export type XY = [number, number];
export type Sample = [pressure: number, temperature: number, salinity: number];
export interface Fix {
  date: string;
  cycle: number;
  xy: XY;
  samples: Sample[];
}
export interface Track {
  wmo: string;
  sourceUrl: string;
  fixes: Fix[];
}

export const loadTracks = () => fetchCachedJson<Track[]>(dataUrl('invisible-ocean.json'));
export const lastDay = 729;
const epoch = Date.UTC(2021, 0, 1);
const ms = 86400000;
export const dayOf = (fix: Fix) => Math.floor((Date.parse(fix.date) - epoch) / ms);
const formatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
export const dateLabel = (day: number) => formatter.format(epoch + day * ms);

export function connected(a: Fix, b: Fix) {
  return b.cycle === a.cycle + 1 && dayOf(b) > dayOf(a) && dayOf(b) - dayOf(a) <= 15;
}

// Unwrap the short leg, then cut exactly at the map seam.
export function leg([x, y]: XY, [lon, lat]: XY, fraction = 1): XY[][] {
  const dx = ((lon - x + 540) % 360) - 180;
  const end = x + fraction * dx;
  const endLat = y + fraction * (lat - y);
  if (Math.abs(end) <= 180) return [[[x, y], [end, endLat]]];
  const seam = Math.sign(end) * 180;
  const mid = y + (lat - y) * (seam - x) / dx;
  return [[[x, y], [seam, mid]], [[-seam, mid], [end - 2 * seam, endLat]]];
}

export function frame({ fixes }: Track, day: number) {
  const next = fixes.find(f => dayOf(f) > day);
  const prev = next ? fixes[fixes.indexOf(next) - 1] : fixes[fixes.length - 1];
  if (!prev) return { next, state: 'Before first fix' };
  if (dayOf(prev) === day) return { prev, next, state: 'Observed fix', xy: prev.xy };
  if (!next) return { prev, state: 'After last fix' };
  if (!connected(prev, next)) return { prev, next, state: 'Gap · no position' };
  const part = leg(prev.xy, next.xy, (day - dayOf(prev)) / (dayOf(next) - dayOf(prev)));
  return { prev, next, state: 'Interpolated', xy: part[part.length - 1][1], part };
}
