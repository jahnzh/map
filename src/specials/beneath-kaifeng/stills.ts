import { stillOverrides as maps, stillDescriptions } from './maps/stills.ts';
import { stillOverrides as models, stillCaptions, stillNotes } from './models/stills.ts';
import { offsetAt, reservoirObservation, reservoirSwitch, sequence } from './timeline.ts';
import { chapters } from './story.ts';
import { evidence } from './maps/evidence.ts';
import type { Evidence } from './stage';

const overrides = { ...models, ...maps };
const { shots } = sequence(chapters);

export function stillFile(id: string, cue: number, p: number) {
  if (id === 'reservoir') return reservoirObservation(p).image + '.webp';
  return overrides[id]?.[cue] ?? id + '.webp';
}

const frames = shots.flatMap((s) => {
  const cues = s.cues.map((c, i) => ({
    time: s.start + c.offset,
    file: stillFile(s.id, i, c.at),
  }));
  if (s.id === 'reservoir') cues.splice(2, 0, { time: s.start + offsetAt(s, reservoirSwitch), file: 'reservoir.webp' });
  return cues;
});
export function nextStill(time: number, file: string) {
  return frames.find((f) => f.time > time && f.file !== file)?.file;
}

export function stillEvidence(id: string): Evidence {
  if (id in evidence) return evidence[id as keyof typeof evidence];
  return { note: stillNotes[id], sources: modelSources[id] };
}

// Keep the two model references available without building geometry or loading
// Three.js. A test compares these with the corresponding animated scene credits.
const modelSources: Record<string, Evidence['sources']> = {
  wuhan: [
    {
      title: 'Platen press, estimated 1930s',
      url: 'https://collections.museumsvictoria.com.au/items/715289',
      credit:
        'Museums Victoria, HT 15172. Date and drive mechanism uncertain. Mechanical reference only. No specific Wuhan machine identified.',
    },
  ],
  silt: [
    {
      title: 'Sediment and channel elevation',
      url: 'https://www.nature.com/articles/s41598-018-30497-4',
      credit: 'Scientific Reports (2018), discussion of sedimentation in the lower Yellow River.',
    },
  ],
};

const descriptions: Record<string, string[]> = {
  ...stillDescriptions,
  street: [
    'A paved lane runs between shops, bicycles and red lanterns.',
    'Under the paving, rubble and river sediment form separate layers.',
    'A section beneath the street marks the flood of 1642.',
    'Fragments of earlier streets and pottery lie buried in the section.',
  ],
  silt: [
    'A cutaway shows the channel between fields.',
    'Silt collects between the dikes, raising the bed.',
    'The raised riverbed is above the fields on both sides.',
  ],
  dujiangyan: [
    'Looking upstream, the Fish Mouth divides the current flowing toward us.',
    'The Inner River on the right supplies irrigation. Overflow crosses Feishayan toward the Outer River on the left.',
    'The narrow Baopingkou intake passes water to the irrigation system.',
  ],
  siege: [
    'Water rises against a reconstructed city wall.',
    'The comparison separates the Xinjiekou plaque on the left, Xinzhengmen paving in the centre and Yulongwan coins on the right.',
    'Broken porcelain lies in sediment at Yongning Wangfu.',
    'Layers of flood sediment fill an overturned pot at Dichen Xiyuan.',
  ],
  wuhan: [
    'A printing press stands inside an imagined Wuhan shop.',
    'Floodwater reaches the press.',
    'Loose pages float in the shop.',
  ],
  return: ['Pottery lies among the buried layers.', 'The modern lane from the opening returns.'],
};
export function description(id: string, cue: number) {
  return descriptions[id]?.[cue];
}

export function stillCaption(id: string, cue: number) {
  if (id === 'dujiangyan' && cue === 1) return 'Min River · Irrigation to the Chengdu Plain';
  if (id === 'avulsion')
    return cue === 0 ? 'Yellow River · Before 1855' : 'Yellow River · Northern course by 1900';
  if (id === 'breach')
    return [
      'Yellow River · Huayuankou · 1938',
      'Yellow River · June 1938',
      'Yellow River · 1938 diversion · Schematic',
      'Yellow River · 1947 return · Schematic',
    ][cue];
  return stillCaptions[id]?.[cue];
}
