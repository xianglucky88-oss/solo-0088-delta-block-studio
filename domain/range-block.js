import { checksum } from './block-checksum.js';
import { minStep, maxStep } from './step-law.js';
import { seed } from './initial-seed.js';
import { toPcm } from './pcm-scale.js';
import { chooseCode } from './quantizer.js';
import { advance } from './predictor.js';
import { putCode } from './nibble.js';
import { RANGE_BLOCK_PREFIX } from './range-format.js';

// 读取到的音块未通过某一道核对时抛出；携带索引记录与原因，便于界面精确定位区间。
export class RangeBlockError extends Error {
  constructor(reason, record, message) {
    super(message);
    this.name = 'RangeBlockError';
    this.reason = reason; // length | checksum | frame-range | params | read
    this.blockIndex = record?.index ?? null;
    this.offset = record?.offset ?? null;
    this.range = record ? { start: record.start, count: record.count, end: record.start + record.count } : null;
  }
}

export function blockIntervalText(record) {
  return `音块 #${record.index}（帧 ${record.start}–${record.start + record.count - 1}，字节偏移 ${record.offset}）`;
}

// 编码 DABX 音块：在 DAB1 的种子/步长/差分码/校验之外，把全局帧范围写入校验覆盖区。
export function encodeRangeBlock(samples, output, record) {
  const view = new DataView(output.buffer, output.byteOffset, output.byteLength);
  const state = seed(samples);
  view.setInt16(0, state.value, true);
  view.setUint16(2, state.step, true);
  view.setUint32(4, record.start, true);
  view.setUint16(8, record.count, true);
  view.setUint16(10, 0, true); // flags
  const payload = output.subarray(RANGE_BLOCK_PREFIX, -2);
  for (let i = 1; i < samples.length; i++) {
    const code = chooseCode(toPcm(samples[i]), state.value, state.step);
    putCode(payload, i - 1, code);
    advance(state, code);
  }
  const sum = checksum(output.subarray(0, -2));
  view.setUint16(output.byteLength - 2, sum, true);
  return sum;
}

// 对实际按字节范围读到的音块依次核对：编码长度 → 校验和 → 帧范围绑定 → 预测器参数/填充。
// 全部通过后才返回可解码状态；任何一步失败都抛 RangeBlockError，不交出样值。
export function verifyRangeBlock(block, record) {
  if (!(block instanceof Uint8Array) || block.byteLength !== record.bytes) {
    throw new RangeBlockError('length', record,
      `${blockIntervalText(record)}实际读到 ${block?.byteLength ?? 0} 字节，与索引声明的编码长度 ${record.bytes} 字节不符。`);
  }
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const storedChecksum = view.getUint16(record.bytes - 2, true);
  const actualChecksum = checksum(block.subarray(0, -2));
  if (actualChecksum !== storedChecksum) {
    throw new RangeBlockError('checksum', record,
      `${blockIntervalText(record)}校验和不符（目录位置 ${record.offset} 的音块已损坏）。`);
  }
  const embeddedStart = view.getUint32(4, true);
  const embeddedCount = view.getUint16(8, true);
  const flags = view.getUint16(10, true);
  if (flags !== 0) throw new RangeBlockError('params', record, `${blockIntervalText(record)}携带未知标志位。`);
  if (embeddedStart !== record.start || embeddedCount !== record.count) {
    throw new RangeBlockError('frame-range', record,
      `目录要求${blockIntervalText(record)}，但该位置读到的音块自带帧范围为帧 ${embeddedStart}–${embeddedStart + embeddedCount - 1}：`
      + '其自身校验虽通过，却属于另一时间位置，已拒绝。');
  }
  const step = view.getUint16(2, true);
  const value = view.getInt16(0, true);
  const payload = block.subarray(RANGE_BLOCK_PREFIX, -2);
  if (step < minStep || step > maxStep || (record.count % 2 === 0 && payload.at(-1) >> 4)) {
    throw new RangeBlockError('params', record, `${blockIntervalText(record)}的预测器参数或填充位无效。`);
  }
  return { value, step, payload, start: embeddedStart, count: embeddedCount };
}
