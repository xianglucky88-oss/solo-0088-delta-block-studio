import { payloadSize } from './nibble.js';

export const blockLengths = Object.freeze([64,128,256,512,1024]);
export function blockBytes(frames) { return 6 + payloadSize(frames); }

export function indexBlocks(frames, blockFrames, headerSize) {
  let offset=headerSize;
  const index=[];
  for (let start=0; start<frames; start+=blockFrames) {
    const count=Math.min(blockFrames,frames-start);
    const bytes=blockBytes(count);
    index.push({ start, count, offset, bytes });
    offset+=bytes;
  }
  return { index, size:offset };
}
