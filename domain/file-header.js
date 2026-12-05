import { validRate } from './wave-format.js';
import { blockLengths, blockCount } from './block-layout.js';

export const headerBytes=16;
const magicDab1=0x44414231; // 'DAB1' in big-endian magic bytes
const magicDab2=0x44414232; // 'DAB2' per-block precision table

export const DAB1_MAGIC=magicDab1;
export const DAB2_MAGIC=magicDab2;

export function validMeta(rate, frames, blockFrames) {
  if (!validRate(rate) || !Number.isInteger(frames) || frames<1 || frames>15*rate || !blockLengths.includes(blockFrames)) throw new Error('音块头中的采样率、帧数或块长越界。');
}

export function readHeader(buffer) {
  const view=new DataView(buffer);
  if (view.byteLength<headerBytes) throw new Error('不是支持的 DAB 音块文件。');
  const magic=view.getUint32(0);
  const rate=view.getUint32(4,true), frames=view.getUint32(8,true), blockFrames=view.getUint16(12,true);
  validMeta(rate,frames,blockFrames);
  if (magic===magicDab1) {
    if (view.getUint16(14,true)!==0) throw new Error('不是支持的 DAB1 音块文件。');
    return { format:1, magic, rate, frames, blockFrames, headerSize:headerBytes, modes:null };
  }
  if (magic===magicDab2) {
    const tableBytes=view.getUint16(14,true);
    const count=blockCount(frames,blockFrames);
    if (tableBytes!==count) throw new Error('DAB2 精度表长度与音块数量不符。');
    if (view.byteLength<headerBytes+tableBytes) throw new Error('DAB2 精度表被截断。');
    const precisionWidths=Array.from({ length:count }, (_,index)=>view.getUint8(headerBytes+index));
    return { format:2, magic, rate, frames, blockFrames, headerSize:headerBytes+tableBytes, precisionWidths };
  }
  throw new Error('不是支持的 DAB1/DAB2 音块文件。');
}

export function writeHeader(buffer,rate,frames,blockFrames) {
  const view=new DataView(buffer);
  view.setUint32(0,magicDab1);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
}

// DAB2 header: the same 16-byte base fields, with uint16@14 holding the
// number of width bytes and one code-width byte (bits per differential code)
// per geometric block immediately following the base header.
export function writeHeaderV2(buffer,rate,frames,blockFrames,widths) {
  const view=new DataView(buffer);
  view.setUint32(0,magicDab2);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
  view.setUint16(14,widths.length,true);
  const bytes=new Uint8Array(buffer);
  for (let index=0; index<widths.length; index++) bytes[headerBytes+index]=widths[index];
}
