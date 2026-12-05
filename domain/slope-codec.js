import { toPcm } from './pcm-scale.js';
import { putCode, getCode } from './nibble.js';
import { slopeSteps, validSlopeStepIndex } from './slope-step.js';
import { rampEstimate, rampReconstruct } from './ramp-predictor.js';

const limitPcm = (value) => Math.min(32767, Math.max(-32768, value));

// 在由相邻样值差限定的整数斜率候选范围内，挑选使斜坡估计残差平方和最小的斜率。
// 对含饱和平台的斜坡，这比单点端点或整体最小二乘更贴近真实线性段。
function fitSlope(pcm, frameCount) {
  if (frameCount < 2) return 0;
  let minDifference = Infinity;
  let maxDifference = -Infinity;
  for (let frame = 1; frame < frameCount; frame += 1) {
    const difference = pcm[frame] - pcm[frame - 1];
    minDifference = Math.min(minDifference, difference);
    maxDifference = Math.max(maxDifference, difference);
  }
  let bestSlope = 0;
  let bestError = Infinity;
  for (let slope = minDifference; slope <= maxDifference; slope += 1) {
    let error = 0;
    for (let frame = 1; frame < frameCount; frame += 1) {
      const residual = pcm[frame] - rampEstimate(pcm[0], slope, frame);
      error += residual * residual;
    }
    if (error < bestError) {
      bestError = error;
      bestSlope = slope;
    }
  }
  return bestSlope;
}

// 斜坡模式编码：首样值作种子，块内以首样值 + 斜率*帧号做线性预测，
// 每个残差仍量化为 4 位码。步长档按真实量化重构的平方误差挑选。
export function encodeSlope(samples, payload) {
  const frameCount = samples.length;
  const pcm = Int16Array.from(samples, toPcm);
  const seedValue = pcm[0];
  const slope = fitSlope(pcm, frameCount);

  let bestIndex = 0;
  let bestError = Infinity;
  for (let stepIndex = 0; stepIndex < slopeSteps.length; stepIndex += 1) {
    let error = 0;
    for (let frame = 1; frame < frameCount; frame += 1) {
      const estimate = rampEstimate(seedValue, slope, frame);
      const residual = pcm[frame] - estimate;
      const step = slopeSteps[stepIndex];
      const magnitude = Math.min(7, Math.round(Math.abs(residual) / step));
      const reconstructed = limitPcm(estimate + step * magnitude * (residual < 0 && magnitude > 0 ? -1 : 1));
      const difference = pcm[frame] - reconstructed;
      error += difference * difference;
    }
    if (error < bestError) {
      bestError = error;
      bestIndex = stepIndex;
    }
  }

  const step = slopeSteps[bestIndex];
  for (let frame = 1; frame < frameCount; frame += 1) {
    const residual = pcm[frame] - rampEstimate(seedValue, slope, frame);
    const magnitude = Math.min(7, Math.round(Math.abs(residual) / step));
    const code = magnitude | (residual < 0 && magnitude > 0 ? 8 : 0);
    putCode(payload, frame - 1, code);
  }
  return { seedValue, slope, stepIndex: bestIndex };
}

export function decodeSlopeCodes(seedValue, slope, stepIndex, payload, frameCount) {
  if (!validSlopeStepIndex(stepIndex)) throw new Error('斜坡步长索引越界。');
  const values = new Int16Array(frameCount);
  values[0] = limitPcm(seedValue);
  for (let frame = 1; frame < frameCount; frame += 1) {
    values[frame] = rampReconstruct(seedValue, slope, frame, getCode(payload, frame - 1), stepIndex);
  }
  return values;
}
