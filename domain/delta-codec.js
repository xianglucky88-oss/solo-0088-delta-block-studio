import { seed } from './initial-seed.js';
import { toPcm } from './pcm-scale.js';
import { chooseCode } from './quantizer.js';
import { advance } from './predictor.js';
import { putCode, getCode } from './nibble.js';

// 原自适应四位差分编码：保留既有预测器、步长律与码流布局。
export function encodeDelta(samples, payload) {
  const state = seed(samples);
  for (let i = 1; i < samples.length; i += 1) {
    const code = chooseCode(toPcm(samples[i]), state.value, state.step);
    putCode(payload, i - 1, code);
    advance(state, code);
  }
  return { seedValue: state.value, step: state.step };
}

export function decodeDeltaCodes(seedValue, step, payload, frameCount) {
  const state = { value: seedValue, step };
  const values = new Int16Array(frameCount);
  values[0] = seedValue;
  for (let frame = 1; frame < frameCount; frame += 1) {
    values[frame] = advance(state, getCode(payload, frame - 1));
  }
  return values;
}
