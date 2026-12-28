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
  cues: readonly { at: number; text: string }[];
  note: string;
  sources: readonly Source[];
}

export function sequence<T extends { duration: number }>(chapters: readonly T[]) {
  let total = 0;
  const shots = chapters.map((chapter) => {
    const start = total;
    total += chapter.duration;
    return { ...chapter, start, end: total };
  });
  function at(time: number) {
    const next = shots.findIndex((shot) => shot.end > time);
    const index = next < 0 ? shots.length - 1 : next;
    const shot = shots[index];
    const p = Math.min(1, Math.max(0, (time - shot.start) / shot.duration));
    return { index, shot, p };
  }
  return { shots, total, at };
}

// Continuous integer slider coordinates. 1 BCE immediately precedes 1 CE.
export const tick = (year: number) => (year > 0 ? year - 1 : year);
export const yearAt = (value: number) => (value >= 0 ? value + 1 : value);
export const yearText = (year: number) => (year < 0 ? `${-year} BCE` : `${year} CE`);
export const clock = (time: number) =>
  Math.floor(time / 60) + ':' + String(Math.floor(time % 60)).padStart(2, '0');
