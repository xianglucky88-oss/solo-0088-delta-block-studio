import { readBlock } from './read-block.js';
import { fromPcm } from './pcm-scale.js';
import { getCode } from './nibble.js';
import { advance } from './predictor.js';
import { modeSlope } from './mode-flags.js';
import { rampReconstruct } from './ramp-predictor.js';

// 块首直接读回种子（原始首样值），不依赖任何前一块状态，因此可独立定位。
// 斜坡模式按帧号直接计算，可从窗口首帧开始；差分模式须从块首顺推，但同样无需前一块。
export function decodeBlock(buffer, record, begin, end, destination) {
  const state = readBlock(buffer, record);
  const after = Math.min(record.count, end - record.start);
  const start = Math.max(0, begin - record.start);

  if (state.mode === modeSlope) {
    for (let frame = start; frame < after; frame += 1) {
      const value = frame === 0
        ? state.value
        : rampReconstruct(state.value, state.slope, frame, getCode(state.payload, frame - 1), state.stepIndex);
      destination[record.start + frame - begin] = fromPcm(value);
    }
    return;
  }

  const predictor = { value: state.value, step: state.step };
  for (let frame = 0; frame < after; frame += 1) {
    const value = frame === 0 ? state.value : advance(predictor, getCode(state.payload, frame - 1));
    if (frame >= start) destination[record.start + frame - begin] = fromPcm(value);
  }
}
