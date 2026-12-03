import { seed } from './initial-seed.js';
import { toPcm } from './pcm-scale.js';
import { chooseCode } from './quantizer.js';
import { advance } from './predictor.js';
import { putCode } from './nibble.js';
import { checksum } from './block-checksum.js';

export function encodeBlock(samples, output) {
  const view=new DataView(output.buffer,output.byteOffset,output.byteLength);
  const state=seed(samples);
  view.setInt16(0,state.value,true);
  view.setUint16(2,state.step,true);
  const payload=output.subarray(4,-2);
  for (let i=1; i<samples.length; i++) {
    const code=chooseCode(toPcm(samples[i]),state.value,state.step);
    putCode(payload,i-1,code);
    advance(state,code);
  }
  view.setUint16(view.byteLength-2,checksum(output.subarray(0,-2)),true);
}
