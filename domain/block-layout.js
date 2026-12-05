import { payloadSize, payloadSizeFor } from './nibble.js';

export const blockLengths = Object.freeze([64,128,256,512,1024]);
export function blockBytes(frames) { return 6 + payloadSize(frames); }

export function blockCount(frames, blockFrames) {
  return Math.ceil(frames / blockFrames);
}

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

// Mode-aware layout for DAB2.  `bitsForMode` maps a header mode byte to the
// code width of that block's precision level.
export function indexBlocksModes(frames, blockFrames, headerSize, modes, bitsForMode) {
  let offset=headerSize;
  const index=[];
  let block=0;
  for (let start=0; start<frames; start+=blockFrames, block++) {
    const count=Math.min(blockFrames,frames-start);
    const mode=modes[block];
    const bits=bitsForMode(mode);
    const bytes=6 + payloadSizeFor(count,bits);
    index.push({ start, count, offset, bytes, mode, bits });
    offset+=bytes;
  }
  return { index, size:offset };
}
