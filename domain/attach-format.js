// DAP1 恢复附件容器：把若干 [begin,end) 帧区间的原始 16 位样值
// 与它所绑定的 DAB 内容指纹一起交付。附件可含多个区间，区间可重叠、
// 可跨 DAB 音块边界。容器布局（全部小端）：
//
//   0..3   魔数 ASCII "DAP1"
//   4..5   版本 u16（=1）
//   6..7   标志 u16（保留 0）
//   8..11  采样率 u32
//   12..15 总帧数 u32
//   16..17 DAB 块长 u16
//   18..21 绑定 DAB 字节数 u32
//   22..29 绑定 DAB 的 FNV-1a64 指纹 u64
//   30..33 保留 u32（=0）
//   34..35 区间数 u16
//   36..   区间目录，每项 24 字节：
//            begin u32 @0 / end u32 @4 / count u32 @8 /
//            codec u16 @12 / 保留 u16 @14 /
//            payloadOffset u32 @16（相对载荷段起点）/ payloadLength u32 @20
//   目录后  载荷段（各区间编码样值，按目录顺序紧凑排列）
//   末 4 字节  前面全部字节的 FNV-1a32 校验和 u32

import { fnv1a32, fnv1a64 } from './hash.js';
import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';
import { encodeIntervalPayload, decodeIntervalPayload } from './attach-codec.js';

export const ATTACH_MAGIC = 'DAP1';
export const ATTACH_VERSION = 1;
export const attachHeaderBytes = 36;
export const attachEntryBytes = 24;
export const attachChecksumBytes = 4;
export const attachMaxIntervals = 1024;

export function toArrayBuffer(input) {
  if (input instanceof ArrayBuffer) return input;
  if (ArrayBuffer.isView(input)) {
    return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength);
  }
  throw new Error('DAB 或附件数据必须是二进制缓冲区。');
}

function writeMagic(bytes, offset, text) {
  for (let i = 0; i < 4; i++) bytes[offset + i] = text.charCodeAt(i);
}

function readMagic(bytes, offset) {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

export function serializeAttachment(meta, intervals) {
  if (!Array.isArray(intervals) || intervals.length === 0) throw new Error('附件至少需要一个保护区间。');
  if (intervals.length > attachMaxIntervals) throw new Error('单件附件的保护区间过多。');
  const encoded = intervals.map((interval) => {
    const { begin, end, samples } = interval;
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end <= begin) {
      throw new Error('附件区间帧号无效。');
    }
    if (!(samples instanceof Int16Array) || samples.length !== end - begin) {
      throw new Error('附件区间样值数量与 [起点,终点) 帧数不一致。');
    }
    return { begin, end, samples, ...encodeIntervalPayload(samples) };
  });

  const directoryBytes = encoded.length * attachEntryBytes;
  const payloadStart = attachHeaderBytes + directoryBytes;
  const payloadBytes = encoded.reduce((sum, item) => sum + item.bytes.length, 0);
  const total = payloadStart + payloadBytes + attachChecksumBytes;
  const buffer = new ArrayBuffer(total);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  writeMagic(bytes, 0, ATTACH_MAGIC);
  view.setUint16(4, ATTACH_VERSION, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, meta.rate, true);
  view.setUint32(12, meta.frames, true);
  view.setUint16(16, meta.blockFrames, true);
  view.setUint32(18, meta.dabBytes, true);
  view.setBigUint64(22, meta.fingerprint === undefined ? fnv1a64(new Uint8Array(meta.dab ?? new ArrayBuffer(0))) : meta.fingerprint, true);
  view.setUint32(30, 0, true);
  view.setUint16(34, encoded.length, true);

  let payloadOffset = 0;
  encoded.forEach((item, index) => {
    const base = attachHeaderBytes + index * attachEntryBytes;
    view.setUint32(base + 0, item.begin, true);
    view.setUint32(base + 4, item.end, true);
    view.setUint32(base + 8, item.samples.length, true);
    view.setUint16(base + 12, item.codec, true);
    view.setUint16(base + 14, 0, true);
    view.setUint32(base + 16, payloadOffset, true);
    view.setUint32(base + 20, item.bytes.length, true);
    bytes.set(item.bytes, payloadStart + payloadOffset);
    payloadOffset += item.bytes.length;
  });

  view.setUint32(total - attachChecksumBytes, fnv1a32(bytes.subarray(0, total - attachChecksumBytes)), true);
  return buffer;
}

export function parseAttachment(input) {
  const buffer = toArrayBuffer(input);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (bytes.length < attachHeaderBytes + attachChecksumBytes) {
    throw new Error('附件长度不足，不是完整的 DAP1 附件。');
  }
  if (readMagic(bytes, 0) !== ATTACH_MAGIC) {
    throw new Error('不是 DAP1 恢复附件（魔数不符），已拒绝装入。');
  }
  if (view.getUint16(4, true) !== ATTACH_VERSION) {
    throw new Error('附件版本不受支持。');
  }

  const checksumAt = bytes.length - attachChecksumBytes;
  const expectedChecksum = view.getUint32(checksumAt, true);
  const actualChecksum = fnv1a32(bytes.subarray(0, checksumAt));
  if (expectedChecksum !== actualChecksum) {
    throw new Error('附件校验和不符，文件已损坏或被改动，已拒绝装入。');
  }

  const rate = view.getUint32(8, true);
  const frames = view.getUint32(12, true);
  const blockFrames = view.getUint16(16, true);
  const dabBytes = view.getUint32(18, true);
  const fingerprint = view.getBigUint64(22, true);
  const intervalCount = view.getUint16(34, true);

  if (!validRate(rate) || !Number.isInteger(frames) || frames < 1 || frames > 15 * rate || !blockLengths.includes(blockFrames)) {
    throw new Error('附件头部的采样率、帧数或块长无效。');
  }
  if (intervalCount < 1 || intervalCount > attachMaxIntervals) {
    throw new Error('附件区间数量无效。');
  }

  const directoryEnd = attachHeaderBytes + intervalCount * attachEntryBytes;
  if (directoryEnd > checksumAt) throw new Error('附件区间目录被截断。');
  const payloadStart = directoryEnd;
  const payloadSection = bytes.subarray(payloadStart, checksumAt);

  const intervals = [];
  let packedOffset = 0;
  for (let index = 0; index < intervalCount; index++) {
    const base = attachHeaderBytes + index * attachEntryBytes;
    const begin = view.getUint32(base + 0, true);
    const end = view.getUint32(base + 4, true);
    const count = view.getUint32(base + 8, true);
    const codec = view.getUint16(base + 12, true);
    const payloadOffset = view.getUint32(base + 16, true);
    const payloadLength = view.getUint32(base + 20, true);

    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end < begin || end - begin !== count) {
      throw new Error(`附件第 ${index + 1} 个区间的帧范围或样值计数无效。`);
    }
    if (payloadOffset !== packedOffset) throw new Error(`附件第 ${index + 1} 个区间的载荷排列无效。`);
    if (payloadOffset + payloadLength > payloadSection.length) throw new Error(`附件第 ${index + 1} 个区间的载荷越界。`);

    const payload = payloadSection.subarray(payloadOffset, payloadOffset + payloadLength);
    const samples = decodeIntervalPayload(payload, codec, count);
    intervals.push({ begin, end, count, codec, samples });
    packedOffset += payloadLength;
  }
  if (packedOffset !== payloadSection.length) throw new Error('附件载荷段存在未声明字节。');

  return {
    bytes: buffer,
    meta: { rate, frames, blockFrames, dabBytes, fingerprint },
    intervals,
  };
}
