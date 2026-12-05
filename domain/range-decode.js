import { fromPcm } from './pcm-scale.js';
import { getCode } from './nibble.js';
import { advance } from './predictor.js';

// 用已核对的音块状态解码窗口相交帧。每个 DABX 音块自带独立种子，
// 因此从块内任意帧开始都不依赖上一块的预测器状态。
export function decodeRangeBlock(state, record, begin, end, destination) {
  const after = Math.min(record.count, end - record.start);
  const start = Math.max(0, begin - record.start);
  for (let frame = 0; frame < after; frame++) {
    const value = frame === 0 ? state.value : advance(state, getCode(state.payload, frame - 1));
    if (frame >= start) destination[record.start + frame - begin] = fromPcm(value);
  }
}
