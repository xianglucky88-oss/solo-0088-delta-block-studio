import { byId } from './dom.js';
import { download } from './download.js';
import { writeWave } from '../domain/wave-write.js';

export function attachExports(current) {
  byId('export-blocks').onclick=() => download('delta-stream.dab',current().session.file.buffer,'application/octet-stream');
  byId('export-wav').onclick=() => {
    const { result,session }=current();
    download('delta-range.wav',writeWave(session.file.rate,[result.samples]),'audio/wav');
  };
}
