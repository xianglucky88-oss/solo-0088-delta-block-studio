import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';

export const headerBytes=16;
const magic=0x44414231;
// 头偏移 14 的标志位：0 为按头字段均匀分块的传统 DAB1；
// 置 INDEXED_FLAG 时，头后附带显式块索引表，块起点可随剪接布局连续变化。
export const INDEXED_FLAG=0x0001;
const knownFlags=INDEXED_FLAG;

export function validMeta(rate, frames, blockFrames) {
  if (!validRate(rate) || !Number.isInteger(frames) || frames<1 || frames>15*rate || !blockLengths.includes(blockFrames)) throw new Error('音块头中的采样率、帧数或块长越界。');
}

export function readHeader(buffer) {
  const view=new DataView(buffer);
  if (view.byteLength<headerBytes || view.getUint32(0)!==magic) throw new Error('不是支持的 DAB1 音块文件。');
  const flags=view.getUint16(14,true);
  if (flags & ~knownFlags) throw new Error('音块头中的标志不受支持。');
  const rate=view.getUint32(4,true), frames=view.getUint32(8,true), blockFrames=view.getUint16(12,true);
  if (!validRate(rate) || !Number.isInteger(frames) || frames<1 || !blockLengths.includes(blockFrames)) throw new Error('音块头中的采样率、帧数或块长越界。');
  // 传统单素材容器仍受 15 秒素材规模约束；剪接交付件由多个音块接成，允许更长的连续帧轴。
  if ((flags & INDEXED_FLAG)===0 && frames>15*rate) throw new Error('音块头中的采样率、帧数或块长越界。');
  return { rate,frames,blockFrames,flags };
}

export function writeHeader(buffer,rate,frames,blockFrames,flags=0) {
  const view=new DataView(buffer);
  view.setUint32(0,magic);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
  view.setUint16(14,flags,true);
}
