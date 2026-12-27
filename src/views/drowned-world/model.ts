export const width = 2160;
export const height = 1080;
export const minimum = -11000;
export const maximum = 9000;

// Give the shelves half the track, with one metre per keyboard step there.
export function levelAt(step: number) {
  const outer = step < 0 ? -minimum : maximum;
  const t = Math.max(0, Math.abs(step) - 200) / 200;
  return Math.sign(step) * Math.round(Math.min(200, Math.abs(step)) + 200 * t + (outer - 400) * t * t);
}

export function stepAt(level: number) {
  if (Math.abs(level) <= 200) return level;
  const outer = level < 0 ? -minimum : maximum;
  return Math.sign(level) * (200 + 200 * (Math.sqrt(10000 + (outer - 400) * (Math.abs(level) - 200)) - 100) / (outer - 400));
}

export function indexAt(lng: number, lat: number) {
  const x = Math.floor((((lng + 180) % 360 + 360) % 360) * 6);
  const y = Math.max(0, Math.min(height - 1, Math.floor((lat + 90) * 6)));
  return y * width + x;
}

// Exact spherical area between successive parallels. Sum once at load so that
// a drag only indexes one cumulative bin, including cells exactly at the level.
export function waterTable(grid: Int16Array) {
  const bins = new Float64Array(maximum - minimum + 1);
  for (let y = 0; y < height; y++) {
    const area = Math.cos(y * Math.PI / height) - Math.cos((y + 1) * Math.PI / height);
    for (let i = y * width; i < (y + 1) * width; i++) bins[grid[i] - minimum] += area;
  }
  for (let i = 1; i < bins.length; i++) bins[i] += bins[i - 1];
  return (level: number) => bins[level - minimum] / bins[bins.length - 1] * 100;
}
