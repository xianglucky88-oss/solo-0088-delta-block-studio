import { checksum } from './block-checksum.js';
import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';
import { payloadSize } from './nibble.js';

// DABX：可按字节范围打开的差分音块交付容器。
// 布局：[32 字节头][定长索引 n*16][音块数据]。
// 头部与索引各自带校验；每个音块在其校验覆盖区内携带全局帧范围，
// 读取时必须与索引记录的 start/count 一致，防止目录指向另一时间位置的音块。
export const RANGE_MAGIC = 0x44414258; // 语义为 'DABX'（小端写入后磁盘字节为 XBAD）
export const RANGE_VERSION = 1;
export const RANGE_HEADER_BYTES = 32;
export const RANGE_ENTRY_BYTES = 16; // start u32, count u32, offset u32, bytes u32
export const RANGE_BLOCK_PREFIX = 12; // seed i16, step u16, blockStart u32, blockCount u16, flags u16
export const RANGE_BLOCK_TRAILER = 2; // 音块校验和 u16

export function rangeBlockBytes(frameCount) {
  return RANGE_BLOCK_PREFIX + payloadSize(frameCount) + RANGE_BLOCK_TRAILER;
}

export function validateRangeMeta(rate, frames, blockFrames) {
  if (!validRate(rate) || !Number.isInteger(frames) || frames < 1 || frames > 15 * rate || !blockLengths.includes(blockFrames)) {
    throw new Error('范围容器头中的采样率、帧数或块长越界。');
  }
}

// 由元数据推导规范索引几何：索引紧随头部，音块紧随索引且首尾相接。
export function buildRangeRecords(frames, blockFrames) {
  const blockCount = Math.ceil(frames / blockFrames);
  const indexLength = blockCount * RANGE_ENTRY_BYTES;
  const dataStart = RANGE_HEADER_BYTES + indexLength;
  const records = [];
  let offset = dataStart;
  for (let start = 0, index = 0; start < frames; start += blockFrames, index++) {
    const count = Math.min(blockFrames, frames - start);
    const bytes = rangeBlockBytes(count);
    records.push({ index, start, count, offset, bytes });
    offset += bytes;
  }
  return { records, indexLength, dataStart, size: offset };
}

export function writeRangeHeader(buffer, meta, indexBytes) {
  const view = new DataView(buffer);
  view.setUint32(0, RANGE_MAGIC, true);
  view.setUint16(4, RANGE_VERSION, true);
  view.setUint16(6, 0, true); // 标志位，保留为 0
  view.setUint32(8, meta.rate, true);
  view.setUint32(12, meta.frames, true);
  view.setUint16(16, meta.blockFrames, true);
  view.setUint16(18, RANGE_ENTRY_BYTES, true);
  view.setUint32(20, RANGE_HEADER_BYTES, true); // indexOffset
  view.setUint32(24, indexBytes.byteLength, true);
  view.setUint16(28, checksum(indexBytes), true);
  view.setUint16(30, checksum(new Uint8Array(buffer, 0, 30)), true);
}

export function readRangeHeader(headerBytes) {
  if (!(headerBytes instanceof Uint8Array) || headerBytes.byteLength < RANGE_HEADER_BYTES) {
    throw new Error('范围容器头读取不完整，无法按字节范围打开。');
  }
  const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
  if (view.getUint32(0, true) !== RANGE_MAGIC) throw new Error('不是支持的 DABX 字节范围交付文件。');
  if (view.getUint16(4, true) !== RANGE_VERSION) throw new Error('DABX 容器版本不受支持。');
  const rate = view.getUint32(8, true);
  const frames = view.getUint32(12, true);
  const blockFrames = view.getUint16(16, true);
  const entryBytes = view.getUint16(18, true);
  const indexOffset = view.getUint32(20, true);
  const indexLength = view.getUint32(24, true);
  const indexChecksum = view.getUint16(28, true);
  const headerChecksum = view.getUint16(30, true);
  if (checksum(headerBytes.subarray(0, 30)) !== headerChecksum) throw new Error('DABX 容器头校验失败，封装信息不可核对。');
  if (entryBytes !== RANGE_ENTRY_BYTES) throw new Error('DABX 索引条目长度不受支持。');
  if (indexOffset !== RANGE_HEADER_BYTES) throw new Error('DABX 索引位置不受支持。');
  validateRangeMeta(rate, frames, blockFrames);
  if (!Number.isInteger(indexLength) || indexLength <= 0 || indexLength % RANGE_ENTRY_BYTES !== 0) {
    throw new Error('DABX 索引长度无效。');
  }
  return { rate, frames, blockFrames, entryBytes, indexOffset, indexLength, indexChecksum };
}

export function serializeRangeIndex(records) {
  const indexBytes = new Uint8Array(records.length * RANGE_ENTRY_BYTES);
  const view = new DataView(indexBytes.buffer);
  for (const record of records) {
    const o = record.index * RANGE_ENTRY_BYTES;
    view.setUint32(o + 0, record.start, true);
    view.setUint32(o + 4, record.count, true);
    view.setUint32(o + 8, record.offset, true);
    view.setUint32(o + 12, record.bytes, true);
  }
  return indexBytes;
}

// 校验索引自身的校验和，并核对帧范围连续性、编码长度几何、偏移与文件边界。
export function parseRangeIndex(indexBytes, header, sourceSize) {
  if (!(indexBytes instanceof Uint8Array) || indexBytes.byteLength !== header.indexLength) {
    throw new Error('索引读取长度与头部声明不符。');
  }
  if (checksum(indexBytes) !== header.indexChecksum) {
    throw new Error('块索引校验失败，目录可能已损坏。');
  }
  const count = indexBytes.byteLength / RANGE_ENTRY_BYTES;
  const view = new DataView(indexBytes.buffer, indexBytes.byteOffset, indexBytes.byteLength);
  const records = [];
  let expectedStart = 0;
  let cursor = header.indexOffset + header.indexLength;
  for (let i = 0; i < count; i++) {
    const o = i * RANGE_ENTRY_BYTES;
    const start = view.getUint32(o + 0, true);
    const blockCount = view.getUint32(o + 4, true);
    const offset = view.getUint32(o + 8, true);
    const bytes = view.getUint32(o + 12, true);
    if (start !== expectedStart) throw new Error(`索引第 ${i + 1} 条的帧范围不连续。`);
    if (!Number.isInteger(blockCount) || blockCount < 1 || blockCount > header.blockFrames) {
      throw new Error(`索引第 ${i + 1} 条的块帧数越界。`);
    }
    if (bytes !== rangeBlockBytes(blockCount)) {
      throw new Error(`索引第 ${i + 1} 条声明的编码长度与帧范围不符。`);
    }
    if (offset !== cursor) throw new Error(`索引第 ${i + 1} 条的字节偏移不连续。`);
    if (offset + bytes > sourceSize) throw new Error(`索引第 ${i + 1} 条的音块超出文件末尾。`);
    records.push({ index: i, start, count: blockCount, offset, bytes });
    expectedStart += blockCount;
    cursor += bytes;
  }
  if (expectedStart !== header.frames) throw new Error('索引记录的帧总数与头部帧数不符。');
  if (cursor !== sourceSize) throw new Error('文件长度与索引末块位置不符。');
  return records;
}

export function rangeBudget(delivery) {
  const bytes = delivery.source.size;
  return {
    bytes,
    blocks: delivery.records.length,
    bitsPerFrame: (8 * bytes) / delivery.frames,
    ratio: (delivery.frames * 2) / bytes,
  };
}
