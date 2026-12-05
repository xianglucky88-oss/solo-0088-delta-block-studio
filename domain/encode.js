import { indexBlocks } from './block-layout.js';
import { headerBytes, validMeta, writeHeader } from './file-header.js';
import { encodeBlock } from './encode-block.js';
import { encodePlan } from './plan-encode.js';
import { blockCount } from './block-layout.js';
import { PRECISIONS } from './precision.js';

// Fixed-precision DAB1 encoder (original behavior, used by the shipped demos
// and by the "previous valid deliverable" path).  With an optional precision
// plan argument it instead produces a DAB2 variable-precision container:
//   encode(source, blockFrames)                       -> DAB1, all blocks 4-bit
//   encode(source, blockFrames, 2)                   -> DAB2, every block level 2
//   encode(source, blockFrames, [0,1,2,...])         -> DAB2 per-block ladder indices
//   encode(source, blockFrames, { modes, precisions })
export function encode(source, blockFrames, plan) {
  const { rate, samples } = source;
  validMeta(rate,samples.length,blockFrames);

  if (plan !== undefined && plan !== null) {
    let modes;
    let precisions;
    if (Array.isArray(plan)) {
      modes = plan;
    } else if (typeof plan === 'number') {
      modes = new Array(blockCount(samples.length, blockFrames)).fill(plan);
    } else {
      modes = plan.modes ?? plan.levels ?? plan.precisionModes;
      precisions = plan.precisions ?? plan.ladder;
      if (typeof plan.precision === 'number') {
        modes = new Array(blockCount(samples.length, blockFrames)).fill(plan.precision);
      }
      if (typeof plan.level === 'number') {
        modes = new Array(blockCount(samples.length, blockFrames)).fill(plan.level);
      }
    }
    if (!Array.isArray(modes)) throw new Error('精度组合必须是每块一个级别的数组。');
    return encodePlan(source, blockFrames, modes, precisions ?? PRECISIONS).buffer;
  }

  const { index, size }=indexBlocks(samples.length,blockFrames,headerBytes);
  const buffer=new ArrayBuffer(size);
  writeHeader(buffer,rate,samples.length,blockFrames);
  for (const record of index) {
    const input=samples.subarray(record.start,record.start+record.count);
    encodeBlock(input,new Uint8Array(buffer,record.offset,record.bytes));
  }
  return buffer;
}
