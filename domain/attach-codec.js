// 附件内单个保护区间的原始 16 位样值载荷。
// 两种无损编码：
//   PAYLOAD_RAW：逐样 int16 小端，任意音频都精确；
//   PAYLOAD_RLE：连续相同样值写成 (int16 样值, LEB128 游程长度)，
//                对题目这类长恒定段素材非常紧凑。
// 制件时两种都编码并取较短者；解码端按目录中的 codec 严格还原。

import { encodeUvarint, decodeUvarint } from './varint.js';

export const PAYLOAD_RAW = 0;
export const PAYLOAD_RLE = 1;

export function encodeRawSamples(samples) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) view.setInt16(i * 2, samples[i], true);
  return bytes;
}

export function encodeRleSamples(samples) {
  const parts = [];
  let total = 0;
  const push = (part) => { parts.push(part); total += part.length; };
  let run = 0;
  while (run < samples.length) {
    const value = samples[run];
    let end = run + 1;
    while (end < samples.length && samples[end] === value) end++;
    const length = end - run;
    const head = new Uint8Array(2);
    new DataView(head.buffer).setInt16(0, value, true);
    push(head);
    push(encodeUvarint(length));
    run = end;
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

export function encodeIntervalPayload(samples) {
  const raw = encodeRawSamples(samples);
  const rle = encodeRleSamples(samples);
  return rle.length < raw.length
    ? { codec: PAYLOAD_RLE, bytes: rle }
    : { codec: PAYLOAD_RAW, bytes: raw };
}

function dataViewOf(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function decodeRawSamples(bytes, count) {
  if (bytes.length !== count * 2) throw new Error('附件原始样值字节数与区间帧数不符。');
  const output = new Int16Array(count);
  const view = dataViewOf(bytes);
  for (let i = 0; i < count; i++) output[i] = view.getInt16(i * 2, true);
  return output;
}

export function decodeRleSamples(bytes, count) {
  const output = new Int16Array(count);
  const view = dataViewOf(bytes);
  let filled = 0;
  let offset = 0;
  while (offset < bytes.length) {
    if (offset + 2 > bytes.length) throw new Error('附件游程样值头被截断。');
    const value = view.getInt16(offset, true);
    offset += 2;
    const decoded = decodeUvarint(bytes, offset);
    const length = decoded.value;
    offset = decoded.next;
    if (!Number.isInteger(length) || length <= 0 || filled + length > count) {
      throw new Error('附件游程长度无效或超出区间帧数。');
    }
    output.fill(value, filled, filled + length);
    filled += length;
  }
  if (filled !== count) throw new Error('附件游程还原样值数与区间帧数不符。');
  return output;
}

export function decodeIntervalPayload(bytes, codec, count) {
  if (codec === PAYLOAD_RAW) return decodeRawSamples(bytes, count);
  if (codec === PAYLOAD_RLE) return decodeRleSamples(bytes, count);
  throw new Error('附件使用了不受支持的样值编码方式。');
}
