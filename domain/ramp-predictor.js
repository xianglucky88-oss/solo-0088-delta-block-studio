import { slopeStepAt } from './slope-step.js';

const limitPcm = (value) => Math.min(32767, Math.max(-32768, value));

// 斜坡模式：估计值为首样值加线性斜率，预测器仅对重构值做限幅，不回绕。
export function rampEstimate(seedValue, slope, frame) {
  return limitPcm(seedValue + slope * frame);
}

// 用与编码端一致的规则把残差码还原为一个重构样值。
export function rampReconstruct(seedValue, slope, frame, code, stepIndex) {
  const step = slopeStepAt(stepIndex);
  const magnitude = code & 7;
  const sign = code & 8 ? -1 : 1;
  const residual = step * magnitude * sign;
  return limitPcm(rampEstimate(seedValue, slope, frame) + residual);
}
