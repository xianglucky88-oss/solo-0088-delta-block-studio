import { RANGE_HEADER_BYTES, validateRangeMeta, buildRangeRecords, serializeRangeIndex, writeRangeHeader } from './range-format.js';
import { encodeRangeBlock } from './range-block.js';

// 把单声道 PCM 素材编码为 DABX 字节范围交付容器（ArrayBuffer）。
// 与 DAB1 使用同一套自适应四位差分码与独立种子，区别是头部+可核对索引，
// 且每个音块内嵌帧范围绑定。
export function encodeRangeContainer(source, blockFrames) {
  const { rate, samples } = source;
  validateRangeMeta(rate, samples.length, blockFrames);
  const { records, indexLength, size } = buildRangeRecords(samples.length, blockFrames);
  const buffer = new ArrayBuffer(size);
  for (const record of records) {
    const input = samples.subarray(record.start, record.start + record.count);
    const target = new Uint8Array(buffer, record.offset, record.bytes);
    encodeRangeBlock(input, target, record);
  }
  const indexBytes = serializeRangeIndex(records);
  new Uint8Array(buffer, RANGE_HEADER_BYTES, indexBytes.byteLength).set(indexBytes);
  writeRangeHeader(buffer, { rate, frames: samples.length, blockFrames }, indexBytes);
  return buffer;
}
