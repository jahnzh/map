import { chapters } from './story';
import { sequence, type Chapter } from './timeline';

export const film = sequence<Chapter>(chapters);

export const isMap = (id: string) => ['rivers', 'canal', 'avulsion', 'breach', 'reservoir'].includes(id);

// Keep the restoration and the last excavation visible through their final cues.
export const bridgeSeconds = (id: string) => (id === 'breach' || id === 'siege' ? 0.9 : 1.6);
