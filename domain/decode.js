import { seekBlocks } from './seek.js';
import { decodeBlock } from './decode-block.js';
import { decodeStereo } from './stereo-decode.js';

export function decode(file,begin=0,end=file.frames) {
  if (file.format==='dab2' || file.channels===2) return decodeStereo(file,begin,end);
  const blocks=seekBlocks(file,begin,end);
  const samples=new Float32Array(end-begin);
  for (const record of blocks) decodeBlock(file.buffer,record,begin,end,samples);
  return { samples, blocks:blocks.length };
}
