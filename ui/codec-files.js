import { byId } from './dom.js';
import { download } from './download.js';
import { writeWave } from '../domain/wave-write.js';

export function attachExports(current) {
  byId('export-blocks').onclick=() => download('delta-stream.dab',current().session.file.buffer,'application/octet-stream');
  byId('export-wav').onclick=() => {
    const { result,session }=current();
    // 立体声结果导出两轨 WAV（左右顺序与原声道一致）；单声道导出一轨。
    const tracks=result.tracks ?? [result.samples];
    download('delta-range.wav',writeWave(session.file.rate,tracks),'audio/wav');
  };
}
