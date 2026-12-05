import { toPcm } from './pcm-scale.js';
import { minStep, maxStep } from './step-law.js';

// 直接对整数 PCM 组件轨计算独立预测种子（首样值 + 由前若干样帧
// 运动量推得的步长）。立体声的每个配对组件块复用同一规则。
export function seedInteger(values) {
  const value = values[0];
  const count = Math.min(values.length, 9);
  let previous = value, movement = 0;
  for (let i = 1; i < count; i++) {
    const sample = values[i];
    movement += Math.abs(sample - previous);
    previous = sample;
  }
  const step = Math.floor(movement / (2 * Math.max(1, count - 1)));
  return { value, step: Math.min(maxStep, Math.max(minStep, step)) };
}

export function seed(samples) {
  return seedInteger(Int32Array.from(samples, toPcm));
}
