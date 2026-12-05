import { blockBytes } from './block-layout.js';
import { headerBytes } from './file-header.js';

// DAB2 容器由若干“段”顺序组成，段网格与块长一致（最后一段为短尾段，
// 记录实际样帧数）。每段布局：
//   偏移 +0  Uint8  表示标记（0=lr，1=ms）
//   偏移 +1  Uint8  保留（0）
//   偏移 +2  组件块 A（标准 DAB 差分音块，blockBytes(count) 字节）
//   其后     组件块 B（同长度，缺失即配对不完整）
// 两个组件块各自携带独立种子、步长、校验，可被原有 readBlock 校验。

export const segmentTagBytes = 2;

export function componentBlockBytes(frames) {
  return blockBytes(frames);
}

export function segmentBytes(frames) {
  return segmentTagBytes + 2 * blockBytes(frames);
}

export function indexStereoSegments(frames, blockFrames, headerSize = headerBytes) {
  let offset = headerSize;
  const index = [];
  for (let start = 0; start < frames; start += blockFrames) {
    const count = Math.min(blockFrames, frames - start);
    const bytesEach = blockBytes(count);
    const bytes = segmentBytes(count);
    const tagOffset = offset;
    const a = { offset: offset + segmentTagBytes, bytes: bytesEach, count };
    const b = { offset: a.offset + bytesEach, bytes: bytesEach, count };
    index.push({ start, count, offset, bytes, tagOffset, a, b });
    offset += bytes;
  }
  return { index, size: offset };
}

// 兼容别名：部分调用方按“段索引”命名。
export const indexStereo = indexStereoSegments;
export const layoutStereoSegments = indexStereoSegments;
