import { readHeader, headerBytes } from './file-header.js';
import { indexBlocks } from './block-layout.js';
import { readBlock } from './read-block.js';
import { openStereoBlocks } from './stereo-open.js';

export function openBlocks(buffer) {
  const meta=readHeader(buffer);
  if (meta.format==='dab2') return openStereoBlocks(buffer,meta);
  const { index, size }=indexBlocks(meta.frames,meta.blockFrames,headerBytes);
  if (size!==buffer.byteLength) throw new Error('文件长度与末块位置不符。');
  for (const record of index) readBlock(buffer,record);
  return { ...meta,index,buffer };
}
