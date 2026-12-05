import { headerBytes, magic } from './file-header.js';
import { indexBlocks } from './block-layout.js';
import { openBlocks } from './open-blocks.js';
import { journalMagic, journalStates, readJournalHeader } from './journal-header.js';
import { continueRecorder } from './recorder.js';

function finalized(product, frames) {
  return {
    get confirmedFrames() { return frames; },
    get resumeOffset() { return frames*2; },
    get bufferedFrames() { return 0; },
    get hasPendingByte() { return false; },
    get sealed() { return true; },
    get done() { return true; },
    feed() { throw new Error('录音已完结交付，无法继续送入 PCM。'); },
    finish() { return product; },
  };
}

export function recoverRecorder(store) {
  if (store.byteLength()<headerBytes) throw new Error('暂存件连头部都不完整。');
  const head=store.read(0,headerBytes);
  const tag=new DataView(head.buffer,head.byteOffset,head.byteLength).getUint32(0);
  if (tag===magic) {
    const product=store.read(0,store.byteLength()).slice().buffer;
    const file=openBlocks(product);
    return finalized(product,file.frames);
  }
  if (tag!==journalMagic) throw new Error('不是录音暂存件。');
  const meta=readJournalHeader(head);
  if (meta.state===journalStates.recording && meta.frames%meta.blockFrames) throw new Error('暂存件确认的帧数与块长不符。');
  if (meta.state===journalStates.sealed && !meta.frames) throw new Error('暂存件完结标记无效。');
  const committed=indexBlocks(meta.frames,meta.blockFrames,headerBytes).size;
  if (store.byteLength()<committed) throw new Error('暂存件缺少已确认的音块。');
  if (store.byteLength()>committed) {
    store.truncate(committed);
    store.sync();
  }
  return continueRecorder(store,meta.rate,meta.blockFrames,meta.frames,meta.state===journalStates.sealed);
}
