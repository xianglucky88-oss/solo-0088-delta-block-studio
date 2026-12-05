import { readHeader, headerBytes, INDEXED_FLAG } from './file-header.js';
import { indexBlocks, blockBytes } from './block-layout.js';
import { readBlock } from './read-block.js';
import { readIndexTable } from './stitch-index.js';

function openIndexed(buffer, meta) {
  const { index, tableBytes }=readIndexTable(buffer);
  let cursor=0;
  for (const record of index) {
    if (record.start!==cursor) throw new Error('剪接索引的帧轴不连续。');
    if (!Number.isInteger(record.count) || record.count<1 || record.count>1024) throw new Error('剪接索引的块长度越界。');
    if (record.bytes!==blockBytes(record.count)) throw new Error('剪接索引记录的块字节数不符。');
    const blockBegin=headerBytes+tableBytes;
    if (!Number.isInteger(record.offset) || record.offset<blockBegin || record.offset+record.bytes>buffer.byteLength) {
      throw new Error('剪接索引的块位置越界。');
    }
    cursor+=record.count;
  }
  if (cursor!==meta.frames) throw new Error('剪接索引帧数与文件头不符。');
  const last=index.at(-1);
  if (last.offset+last.bytes!==buffer.byteLength) throw new Error('文件长度与末块位置不符。');
  return index;
}

export function openBlocks(buffer) {
  const meta=readHeader(buffer);
  let index;
  if (meta.flags & INDEXED_FLAG) {
    index=openIndexed(buffer,meta);
  } else {
    const { index:grid, size }=indexBlocks(meta.frames,meta.blockFrames,headerBytes);
    if (size!==buffer.byteLength) throw new Error('文件长度与末块位置不符。');
    index=grid;
  }
  for (const record of index) readBlock(buffer,record);
  return { ...meta,index,buffer };
}
