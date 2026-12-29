import { chapters } from './story';
import { sequence, type Chapter } from './timeline';

export const film = sequence<Chapter>(chapters);

export const isMap = (id: string) => ['rivers', 'canal', 'avulsion', 'breach', 'reservoir'].includes(id);
