import { byId } from './dom.js';
import { download } from './download.js';
import { writeWave } from '../domain/wave-write.js';
import { encodeRangeContainer } from '../domain/range-container.js';
import { reportFailure } from './notice.js';

// current() 返回当前视图上下文：
// { mode, result, resultRate, strictSession, rangeSession, rangeName, source }
export function attachExports(current, getBlockFrames) {
  byId('export-blocks').onclick = () => {
    const ctx = current();
    if (ctx.mode === 'range') {
      const source = ctx.rangeSession?.delivery?.source;
      const payload = source?.file ?? source?.data ?? ctx.rangeSession?.delivery?.buffer;
      download(ctx.rangeName ?? 'delta-range.dabx', payload, 'application/octet-stream');
      return;
    }
    download('delta-stream.dab', ctx.strictSession.file.buffer, 'application/octet-stream');
  };
  byId('export-wav').onclick = () => {
    const { result, resultRate } = current();
    download('delta-range.wav', writeWave(resultRate, [result.samples]), 'audio/wav');
  };
  byId('export-range').onclick = () => reportFailure(() => {
    const { source } = current();
    if (!source) throw new Error('当前会话没有原声参考，无法编码 DABX；请导入单声道 WAV 或使用合成试听带。');
    const buffer = encodeRangeContainer(source, getBlockFrames());
    download('delta-range.dabx', buffer, 'application/octet-stream');
  });
}
