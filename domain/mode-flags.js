import { validSlopeStepIndex } from './slope-step.js';
import { encodeSlopeValue, decodeSlopeValue } from './slope-value.js';

// 块参数字（偏移 2..3，16 位）复用原先仅存自适应步长的两个字节。
// 原差分模式：自适应步长在 8..8192，最高位（位 15）始终为 0。
// 斜坡模式：位 15 置 1；位 10..14 存 5 位步长索引；位 0..9 存紧凑斜率。
// 因此旧文件参数字恒 < 32768，天然识别为差分模式，保持向后兼容，且不增加字节。
export const modeSlope = 1;
export const modeDelta = 0;
const slopeBit = 0x8000;
const indexShift = 10;
const indexMask = 0x1f;
const slopeBitsMask = 0x03ff;

export function writeModeWord(view, mode, payload) {
  if (mode === modeSlope) {
    const { stepIndex, slope } = payload;
    if (!validSlopeStepIndex(stepIndex)) throw new Error('斜坡模式需要合法的步长索引。');
    view.setUint16(2, slopeBit | (stepIndex << indexShift) | encodeSlopeValue(slope), true);
  } else {
    view.setUint16(2, payload.step, true);
  }
}

export function readModeWord(word) {
  if (word & slopeBit) {
    const stepIndex = (word >> indexShift) & indexMask;
    if (!validSlopeStepIndex(stepIndex)) throw new Error('音块斜坡步长索引越界。');
    const slope = decodeSlopeValue(word & slopeBitsMask);
    return { mode: modeSlope, stepIndex, slope };
  }
  return { mode: modeDelta, step: word };
}
