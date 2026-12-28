import { chapters } from './story';
import { sequence, type Chapter } from './timeline';

export const film = sequence<Chapter>(chapters);
