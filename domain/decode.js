import { seekBlocks } from './seek.js';
import { decodeBlock } from './decode-block.js';

export function decode(file,begin=0,end=file.frames) {
  const blocks=seekBlocks(file,begin,end);
  const samples=new Float32Array(end-begin);
  for (const record of blocks) decodeBlock(file.buffer,record,begin,end,samples);
  return { samples, blocks:blocks.length };
}
