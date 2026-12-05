import { checksum } from './block-checksum.js';
import { minStep, maxStep } from './step-law.js';

export function readBlock(buffer, record) {
  const view=new DataView(buffer, record.offset, record.bytes);
  const block=new Uint8Array(buffer,record.offset,record.bytes);
  if (checksum(block.subarray(0,-2)) !== view.getUint16(record.bytes-2,true)) throw new Error(`起始帧 ${record.start} 的音块校验失败。`);
  const step=view.getUint16(2,true), value=view.getInt16(0,true), payload=block.subarray(4,-2);
  if (step<minStep || step>maxStep) throw new Error('音块预测器参数无效。');
  const bits = record.bits ?? 4;
  const codeCount = record.count - 1;
  const usedBits = codeCount * bits;
  const payloadBytes = payload.length;
  const expectedPayloadBytes = Math.ceil(usedBits / 8);
  if (payloadBytes !== expectedPayloadBytes) throw new Error(`起始帧 ${record.start} 的音块载荷长度错误。`);
  // Unused tail bits of the final payload byte must be zero (padding).
  const usedInLast = usedBits - (payloadBytes - 1) * 8; // 1..8
  if (usedInLast < 8 && (payload.at(-1) >> usedInLast) !== 0) {
    throw new Error('音块填充位无效。');
  }
  return { value, step, payload, bits };
}
