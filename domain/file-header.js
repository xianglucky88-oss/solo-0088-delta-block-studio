import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';

export const headerBytes=16;
export const monoMagic=0x44414231; // 'DAB1'：原有单声道差分音块容器
export const stereoMagic=0x44414232; // 'DAB2'：按段 LR/MS 的双声道容器

export function validMeta(rate, frames, blockFrames) {
  if (!validRate(rate) || !Number.isInteger(frames) || frames<1 || frames>15*rate || !blockLengths.includes(blockFrames)) throw new Error('音块头中的采样率、帧数或块长越界。');
}

function readFields(view) {
  const rate=view.getUint32(4,true), frames=view.getUint32(8,true), blockFrames=view.getUint16(12,true);
  validMeta(rate,frames,blockFrames);
  return { rate, frames, blockFrames };
}

export function readHeader(buffer) {
  const view=new DataView(buffer);
  if (view.byteLength<headerBytes) throw new Error('不是支持的 DAB 音块文件。');
  const fileMagic=view.getUint32(0);
  if (fileMagic===monoMagic) {
    if (view.getUint16(14,true)!==0) throw new Error('不是支持的 DAB1 音块文件。');
    return { ...readFields(view), format:'dab1', magic:fileMagic, channels:1 };
  }
  if (fileMagic===stereoMagic) {
    const channels=view.getUint16(14,true);
    if (channels!==2) throw new Error('DAB2 头中的声道数不受支持。');
    return { ...readFields(view), format:'dab2', magic:fileMagic, channels:2 };
  }
  throw new Error('不是支持的 DAB1/DAB2 音块文件。');
}

export function writeHeader(buffer,rate,frames,blockFrames,channels=1) {
  const view=new DataView(buffer);
  const fileMagic=channels===2 ? stereoMagic : monoMagic;
  view.setUint32(0,fileMagic);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
  // DAB1 保留字段必须为 0；DAB2 用该字段记录声道数。
  view.setUint16(14,channels===2 ? 2 : 0,true);
}

export function writeStereoHeader(buffer,rate,frames,blockFrames) {
  return writeHeader(buffer,rate,frames,blockFrames,2);
}

export function readStereoHeader(buffer) {
  const meta=readHeader(buffer);
  if (meta.format!=='dab2') throw new Error('该容器不是 DAB2 双声道音块。');
  return meta;
}
