import { toPcm } from './pcm-scale.js';
import { minStep, maxStep } from './step-law.js';

export function seed(samples) {
  const value=toPcm(samples[0]);
  const count=Math.min(samples.length,9);
  let previous=value, movement=0;
  for (let i=1; i<count; i++) {
    const sample=toPcm(samples[i]);
    movement += Math.abs(sample-previous);
    previous=sample;
  }
  const step=Math.floor(movement / (2*Math.max(1,count-1)));
  return { value, step:Math.min(maxStep, Math.max(minStep,step)) };
}
