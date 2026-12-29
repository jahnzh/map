export interface Source {
  title: string;
  url: string;
  credit: string;
}
export interface Chapter {
  id: string;
  title: string;
  place: string;
  date: string;
  year: number | null;
  duration: number;
  cues: readonly Cue[];
  note: string;
  sources: readonly Source[];
}

// offset is a local audio time in seconds. at is the corresponding position
// in the original animation, shared by the scene, labels and poster art.
interface Cue {
  offset: number;
  at: number;
  text: string;
}
interface Timing {
  duration: number;
  cues?: readonly Cue[];
}

// Piecewise linear in both directions so seeks never depend on the last frame.
function interpolate(shot: Timing, value: number, from: 'offset' | 'at', to: 'offset' | 'at') {
  let left = { offset: 0, at: 0 };
  let right = { offset: shot.duration, at: 1 };
  for (const cue of shot.cues ?? []) {
    if (cue[from] > value) {
      right = cue;
      break;
    }
    left = cue;
  }
  const f = (value - left[from]) / (right[from] - left[from]);
  return left[to] + f * (right[to] - left[to]);
}

export const offsetAt = (shot: Timing, p: number) => interpolate(shot, p, 'at', 'offset');

export function sequence<T extends Timing>(chapters: readonly T[]) {
  let total = 0;
  const shots = chapters.map((chapter) => {
    const start = total;
    total = Math.round((total + chapter.duration) * 1e6) / 1e6;
    return { ...chapter, start, end: total };
  });
  function at(time: number) {
    const next = shots.findIndex((shot) => shot.end > time);
    const index = next < 0 ? shots.length - 1 : next;
    const shot = shots[index];
    const elapsed = Math.min(shot.duration, Math.max(0, time - shot.start));
    const p = interpolate(shot, elapsed, 'offset', 'at');
    // Subtracting chapter starts can turn an exact .84 cue into .839999…
    // Give scene labels and the transcript the same normalized boundary.
    return { index, shot, p: Math.round(p * 1e12) / 1e12 };
  }
  return { shots, total, at };
}

// Continuous integer slider coordinates. 1 BCE immediately precedes 1 CE.
export const tick = (year: number) => (year > 0 ? year - 1 : year);
export const yearAt = (value: number) => (value >= 0 ? value + 1 : value);
export const yearText = (year: number) => (year < 0 ? `${-year} BCE` : `${year} CE`);
export const clock = (time: number) =>
  Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');

// Only complete calendar years count. Chapter dates can extend past the archive.
export function archiveBins(years: readonly number[]) {
  const first = tick(years[0]);
  const last = tick(years[years.length - 1]);
  const bins = Array.from({ length: Math.ceil((last - first + 1) / 25) }, (_, i) => ({
    start: yearAt(first + i * 25),
    end: yearAt(Math.min(first + i * 25 + 24, last)),
    count: 0,
  }));
  for (const y of years) bins[Math.floor((tick(y) - first) / 25)].count++;
  return bins;
}

export function chapterDates(chapters: readonly Chapter[]) {
  return chapters.flatMap((c, i) => {
    if (!c.year) return [];
    const dates = [{ year: c.year, i, offset: 0, title: c.title }];
    if (c.id === 'breach') {
      const restoration = c.cues.find((cue) => cue.text.includes('1947'));
      if (restoration)
        dates.push({ year: 1947, i, offset: restoration.offset, title: 'Return to the old course' });
    }
    return dates;
  });
}

// The fixed image pair and the animated masks change at the same instant.
// June 2003 is the filling milestone in the narrative, not an image date.
export const reservoirSwitch = 0.41;
export const reservoirObservation = (p: number) =>
  p < reservoirSwitch ? { image: 'reservoir-1993', date: '24 Sep 1993' } : { image: 'reservoir', date: '15 Sep 2013' };
