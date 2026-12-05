import { headerBytes } from './file-header.js';
import { validRate } from './wave-format.js';
import { blockLengths } from './block-layout.js';

export const journalMagic=0x4441424A;
export const journalStates=Object.freeze({ recording:0, sealed:1 });

export function writeJournalHeader(bytes, rate, frames, blockFrames, state) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  view.setUint32(0,journalMagic);
  view.setUint32(4,rate,true);
  view.setUint32(8,frames,true);
  view.setUint16(12,blockFrames,true);
  view.setUint16(14,state,true);
}

export function readJournalHeader(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (view.byteLength<headerBytes || view.getUint32(0)!==journalMagic) throw new Error('不是录音暂存件。');
  const rate=view.getUint32(4,true), frames=view.getUint32(8,true), blockFrames=view.getUint16(12,true), state=view.getUint16(14,true);
  if (!validRate(rate) || !blockLengths.includes(blockFrames) || frames>15*rate || !Object.values(journalStates).includes(state)) throw new Error('录音暂存件头部损坏。');
  return { rate, frames, blockFrames, state };
}
