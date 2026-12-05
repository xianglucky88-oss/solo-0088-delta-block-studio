import { byId } from './dom.js';
import { download } from './download.js';
import { writeWave } from '../domain/wave-write.js';
import { rescueRangeManifest } from '../domain/rescue.js';

export function attachExports(current) {
  byId('export-blocks').onclick=() => download('delta-stream.dab',current().session.file.buffer,'application/octet-stream');
  byId('export-wav').onclick=() => {
    const { result,session }=current();
    download('delta-range.wav',writeWave(session.file.rate,[result.samples]),'audio/wav');
    // 抢救区间的 PCM 本身不携带出处；随 WAV 下载清单，区分真静音与补的静音/不确定占位。
    if (session.rescue && result.rescueRange) {
      const manifest=rescueRangeManifest(result.rescueRange);
      download('delta-range-rescue-markers.json',JSON.stringify(manifest,null,2),'application/json');
    }
  };
}
