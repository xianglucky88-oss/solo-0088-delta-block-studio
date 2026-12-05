import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';

export const headerBytes=16;
export const magic=0x44414231;

export function validMeta(rate, frames, blockFrames) {
  if (!validRate(rate) || !Number.isInteger(frames) || frames<1 || frames>15*rate || !blockLengths.includes(blockFrames)) throw new Error('音块头中的采样率、帧数或块长越界。');
}

export function readHeader(buffer) {
  const view=new DataView(buffer);
  if (view.byteLength<headerBytes || view.getUint32(0)!==magic || view.getUint16(14,true)!==0) throw new Error('不是支持的 DAB1 音块文件。');
  const rate=view.getUint32(4,true), frames=view.getUint32(8,true), blockFrames=view.getUint16(12,true);
  validMeta(rate,frames,blockFrames);
  return { rate,frames,blockFrames };
}

export function writeHeader(buffer,rate,frames,blockFrames) {
  const view=new DataView(buffer);
  view.setUint32(0,magic);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
}
