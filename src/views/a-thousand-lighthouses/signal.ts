export const colours = {
  white: '#fff2cc',
  red: '#ff665b',
  green: '#55efb6',
  yellow: '#ffc030',
};

export const characters = {
  F: 'Fixed', Fl: 'Flashing', LFl: 'Long flash', Iso: 'Isophase', Oc: 'Occulting',
};

export interface Station {
  name?: string;
  sourceUrl: string;
  colour: keyof typeof colours;
  character: keyof typeof characters;
  group?: string;
  period?: number;
  sequence?: string;
  range?: number;
  sector_start?: string;
  sector_end?: string;
}

interface Signal {
  timing: string;
  brightness: (seconds: number) => number;
}

// OSM writes eclipses in parentheses. Rotate an initial eclipse to the end
// since we don't know the absolute phase. Never stretch a mismatched cycle.
function intervals(sequence: string, period: number) {
  const parts = sequence.split(/[+,]/).map(s => s.trim());
  if (parts[0].startsWith('(')) parts.push(parts.shift()!);
  if (parts.length % 2 || parts.some((s, i) =>
    !(i % 2 ? /^\(\d+(\.\d+)?\)$/ : /^\d+(\.\d+)?$/).test(s))) return;
  const durations = parts.map(s => Number(s.replace(/[()]/g, '')));
  if (durations.every(n => n > 0) &&
      Math.abs(durations.reduce((a, b) => a + b) - period) < 0.001) return durations;
}

// The period is the whole group. Give composite groups a longer separation
// and leave a longer rest before the next cycle. All widths here are artistic.
function approximate({ character, group }: Station, period: number) {
  if (character === 'Iso') return [period / 2, period / 2];
  const groups = (group || '1').split('+').map(Number);
  const weights: number[] = groups.flatMap(n => Array.from({ length: n }, (_, i) => i === n - 1 ? 2 : 1));
  weights[weights.length - 1] = 4;
  const unit = period / weights.reduce((a, b) => a + b);
  const shortest = Math.min(...weights) * unit;
  const pulse = Math.min(character === 'LFl' ? 2 : 0.65, shortest * 0.45);
  return weights.flatMap(w => character === 'Oc' ? [w * unit - pulse, pulse] : [pulse, w * unit - pulse]);
}

// Check both recorded and inferred cycles against the mapped characteristic.
// For occulting lights the repeating event is the eclipse, not the lit span.
function consistent({ character, group }: Station, durations: number[], period: number) {
  const count = durations.length / 2;
  if (count > period * 1.5) return false;
  if (group && group.split('+').reduce((sum, n) => sum + Number(n), 0) !== count) return false;
  if (character === 'Iso') return count === 1 && durations[0] === durations[1];
  const occulting = character === 'Oc';
  const pulse = durations[occulting ? 1 : 0];
  if (character === 'LFl' && pulse < 2) return false;
  for (let i = occulting ? 1 : 0; i < durations.length; i += 2) {
    if (durations[i] !== pulse) return false;
  }
  return pulse * count < period / 2;
}

export function makeSignal(station: Station): Signal {
  const { period, sequence, sourceUrl, character, group } = station;
  const steady = { timing: 'Timing unresolved · held steady', brightness: () => 0.65 };
  if (character === 'F') {
    if (group || sequence?.includes('(')) return steady;
    return { timing: 'Fixed', brightness: () => 1 };
  }
  if (!period || period <= 0 || (group && !/^[1-9](\+[1-9])*$/.test(group))) return steady;
  const durations = sequence ? intervals(sequence, period) : approximate(station, period);
  if (!durations || !consistent(station, durations, period)) return steady;
  // Deterministic, independent start phases, with soft shoulders around
  // each lit interval so even a tenth-second blink reads as a gentle pulse.
  const hash = [...sourceUrl].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  const phase = (hash >>> 0) / 2 ** 32 * period;
  return {
    timing: sequence ? 'Recorded sequence' : character === 'Iso' ? 'Equal light & dark' : 'Inferred spacing',
    brightness(seconds) {
      let t = (seconds + phase) % period;
      for (let i = 0; i < durations.length; i++) {
        const d = durations[i];
        if (t < d) {
          const x = Math.min(1, Math.min(t, d - t) / (i % 2 ? 0.45 : Math.min(d / 2, 0.25)));
          return 0.5 + (i % 2 ? -0.5 : 0.5) * x * x * (3 - 2 * x);
        }
        t -= d;
      }
      return 0.5;
    },
  };
}
