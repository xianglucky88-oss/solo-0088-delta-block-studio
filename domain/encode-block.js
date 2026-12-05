import { toPcm } from './pcm-scale.js';
import { checksum } from './block-checksum.js';
import { encodeDelta, decodeDeltaCodes } from './delta-codec.js';
import { encodeSlope, decodeSlopeCodes } from './slope-codec.js';
import { writeModeWord, modeDelta, modeSlope } from './mode-flags.js';

const clampPcm = (value) => Math.min(32767, Math.max(-32768, value));

// 以 16 位 PCM 样值的平方误差之和评估一套实际解码结果。
function squaredError(pcm, decoded) {
  let total = 0;
  for (let frame = 0; frame < pcm.length; frame += 1) {
    const difference = pcm[frame] - decoded[frame];
    total += difference * difference;
  }
  return total;
}

// 每块同时尝试原自适应差分与斜坡预测，用各自真实写出的码解码后比较 SSE：
// 误差相同则保留原差分方式；斜坡严格更优才切换。块长与字节数均不变。
export function encodeBlock(samples, output) {
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const payloadBytes = output.byteLength - 6;
  const frameCount = samples.length;
  const pcm = Int16Array.from(samples, toPcm);

  const deltaPayload = new Uint8Array(payloadBytes);
  const delta = encodeDelta(samples, deltaPayload);
  const deltaDecoded = decodeDeltaCodes(clampPcm(delta.seedValue), delta.step, deltaPayload, frameCount);
  const deltaError = squaredError(pcm, deltaDecoded);

  const slopePayload = new Uint8Array(payloadBytes);
  const slope = encodeSlope(samples, slopePayload);
  const slopeDecoded = decodeSlopeCodes(clampPcm(slope.seedValue), slope.slope, slope.stepIndex, slopePayload, frameCount);
  const slopeError = squaredError(pcm, slopeDecoded);

  const useSlope = slopeError < deltaError;
  const payload = useSlope ? slopePayload : deltaPayload;

  view.setInt16(0, clampPcm(useSlope ? slope.seedValue : delta.seedValue), true);
  if (useSlope) {
    writeModeWord(view, modeSlope, { stepIndex: slope.stepIndex, slope: slope.slope });
  } else {
    writeModeWord(view, modeDelta, { step: delta.step });
  }
  output.set(payload, 4);
  view.setUint16(view.byteLength - 2, checksum(output.subarray(0, -2)), true);
  return { mode: useSlope ? modeSlope : modeDelta, deltaError, slopeError };
}
