import { checksum } from './block-checksum.js';
import { minStep, maxStep } from './step-law.js';

export function readBlock(buffer, record) {
  const view=new DataView(buffer, record.offset, record.bytes);
  const block=new Uint8Array(buffer,record.offset,record.bytes);
  if (checksum(block.subarray(0,-2)) !== view.getUint16(record.bytes-2,true)) throw new Error(`起始帧 ${record.start} 的音块校验失败。`);
  const step=view.getUint16(2,true), value=view.getInt16(0,true), payload=block.subarray(4,-2);
  if (step<minStep || step>maxStep || (record.count%2===0 && payload.at(-1)>>4)) throw new Error('音块预测器参数或填充位无效。');
  return { value, step, payload };
}
