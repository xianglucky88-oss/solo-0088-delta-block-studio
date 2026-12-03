import { byId } from './dom.js';
import { reportFailure } from './notice.js';
import { maxWavBytes } from '../domain/wave-read.js';

export function attachAudioFile(id, receive) {
  const element = byId(id);
  let generation = 0;
  element.onchange = () => reportFailure(async () => {
    const request = ++generation;
    const file = element.files[0];
    element.value = '';
    if (!file) return;
    if (file.size > maxWavBytes) throw new Error('音频文件超过 8 MB。');
    const buffer = await file.arrayBuffer();
    if (request === generation) receive(buffer, file.name);
  });
  return () => { generation++; };
}
