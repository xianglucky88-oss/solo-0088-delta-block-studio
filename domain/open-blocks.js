import { readHeader, headerBytes } from './file-header.js';
import { indexBlocks, indexBlocksModes } from './block-layout.js';
import { readBlock } from './read-block.js';

// Open and fully validate a DAB1 (legacy fixed 4-bit) or DAB2 (per-block
// code-width table) container.  DAB2 header table entries are the block's
// code width in bits (4/6/8 ...), so files are self-describing.
export function openBlocks(buffer) {
  const meta=readHeader(buffer);
  let index, size;
  if (meta.format===2) {
    ({ index, size } = indexBlocksModes(
      meta.frames, meta.blockFrames, meta.headerSize, meta.precisionWidths,
      width => width,
    ));
  } else {
    ({ index, size } = indexBlocks(meta.frames, meta.blockFrames, headerBytes));
  }
  if (size!==buffer.byteLength) throw new Error('文件长度与末块位置不符。');
  for (const record of index) readBlock(buffer,record);
  return { ...meta, index,buffer };
}
