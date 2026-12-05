import { seed } from './initial-seed.js';
import { toPcm } from './pcm-scale.js';
import { choosePrecisionCode, precisionAt } from './precision.js';
import { putCodeWidth } from './nibble.js';
import { decodePrecisionDelta } from './precision.js';
import { checksum } from './block-checksum.js';

// Encode one independent block into `output` (a Uint8Array view whose byte
// length equals the record's block size).  The wire layout is identical to
// the original DAB1 block for every precision:
//   [0..2) int16 seed sample (PCM)
//   [2..4) uint16 seed step
//   [4 .. length-2) width-packed differential codes (count-1 codes)
//   [length-2 .. length) uint16 LE checksum over the preceding bytes
// The precision (code width) is carried by the DAB2 header mode table, not
// by the block itself, so a level-0 block is byte-for-byte the legacy format.
export function encodeBlockAt(samples, output, level = 0, ladder) {
  const precision = precisionAt(level, ladder);
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const state = seed(samples);
  view.setInt16(0, state.value, true);
  view.setUint16(2, state.step, true);
  const payload = output.subarray(4, -2);
  for (let i = 1; i < samples.length; i++) {
    const code = choosePrecisionCode(toPcm(samples[i]), state.value, state.step, precision);
    putCodeWidth(payload, i - 1, code, precision.bits);
    decodePrecisionDelta(state, code, precision);
  }
  view.setUint16(view.byteLength - 2, checksum(output.subarray(0, -2)), true);
  return { seedValue: state.value, seedStep: state.step, precision };
}
