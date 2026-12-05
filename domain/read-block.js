import { checksum } from './block-checksum.js';
import { minStep, maxStep } from './step-law.js';
import { readModeWord, modeDelta, modeSlope } from './mode-flags.js';

export function readBlock(buffer, record) {
  const view = new DataView(buffer, record.offset, record.bytes);
  const block = new Uint8Array(buffer, record.offset, record.bytes);
  if (checksum(block.subarray(0, -2)) !== view.getUint16(record.bytes - 2, true)) throw new Error(`起始帧 ${record.start} 的音块校验失败。`);
  const value = view.getInt16(0, true);
  const payload = block.subarray(4, -2);
  const modeInfo = readModeWord(view.getUint16(2, true));
  if (modeInfo.mode === modeDelta) {
    const { step } = modeInfo;
    if (step < minStep || step > maxStep || (record.count % 2 === 0 && payload.at(-1) >> 4)) throw new Error('音块预测器参数或填充位无效。');
    return { mode: modeDelta, value, step, payload };
  }
  if (record.count % 2 === 0 && payload.at(-1) >> 4) throw new Error('音块填充位无效。');
  return { mode: modeSlope, value, slope: modeInfo.slope, stepIndex: modeInfo.stepIndex, payload };
}
