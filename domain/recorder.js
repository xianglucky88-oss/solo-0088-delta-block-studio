import { headerBytes, validMeta, writeHeader } from './file-header.js';
import { blockBytes, blockLengths, indexBlocks } from './block-layout.js';
import { encodeBlock } from './encode-block.js';
import { fromPcm } from './pcm-scale.js';
import { validRate } from './wave-format.js';
import { journalStates, writeJournalHeader } from './journal-header.js';

// 存储接口：{ byteLength(), read(offset,length), write(offset,bytes), truncate(size), sync() }。
// 暂存件与成品同布局：确认块直接写在成品中的最终偏移，头内记录已确认帧数作为提交指针。
export function createRecorder(store, rate, blockFrames) {
  if (!validRate(rate) || !blockLengths.includes(blockFrames)) throw new Error('采样率或块长不受支持。');
  const scratch=new Uint8Array(headerBytes);
  writeJournalHeader(scratch,rate,0,blockFrames,journalStates.recording);
  store.truncate(0);
  store.write(0,scratch);
  store.sync();
  return continueRecorder(store,rate,blockFrames,0,false);
}

export function continueRecorder(store, rate, blockFrames, confirmedFrames, sealed) {
  const samples=new Float32Array(blockFrames);
  const scratch=new Uint8Array(headerBytes);
  let confirmed=confirmedFrames, buffered=0, pending=null, isSealed=sealed, done=false, delivered=null;

  function commit(state) {
    writeJournalHeader(scratch,rate,confirmed,blockFrames,state);
    store.write(0,scratch);
    store.sync();
  }

  function flushBlock() {
    const output=new Uint8Array(blockBytes(blockFrames));
    encodeBlock(samples,output);
    store.write(headerBytes+(confirmed/blockFrames)*blockBytes(blockFrames),output);
    store.sync();
    confirmed+=blockFrames;
    buffered=0;
    commit(journalStates.recording);
  }

  function take(low, high) {
    if (confirmed+buffered>=15*rate) throw new Error('录音超出容器时长上限。');
    samples[buffered++]=fromPcm((high<<8|low)<<16>>16);
    if (buffered===blockFrames) flushBlock();
  }

  function feed(bytes) {
    if (isSealed || done) throw new Error('录音已结束，无法继续送入 PCM。');
    let offset=0;
    if (pending!==null) {
      if (!bytes.length) return;
      take(pending,bytes[0]);
      pending=null;
      offset=1;
    }
    for (; offset+1<bytes.length; offset+=2) take(bytes[offset],bytes[offset+1]);
    if (offset<bytes.length) pending=bytes[offset];
  }

  function finish() {
    if (done) return delivered;
    if (pending!==null) throw new Error('最后一个样帧不完整，无法完结录音。');
    if (!isSealed) {
      const total=confirmed+buffered;
      validMeta(rate,total,blockFrames);
      if (buffered) {
        const output=new Uint8Array(blockBytes(buffered));
        encodeBlock(samples.subarray(0,buffered),output);
        store.write(headerBytes+(confirmed/blockFrames)*blockBytes(blockFrames),output);
        store.sync();
        confirmed=total;
        buffered=0;
      }
      commit(journalStates.sealed);
      isSealed=true;
    }
    const { size }=indexBlocks(confirmed,blockFrames,headerBytes);
    store.truncate(size);
    store.sync();
    const head=new Uint8Array(headerBytes);
    writeHeader(head.buffer,rate,confirmed,blockFrames);
    store.write(0,head);
    store.sync();
    done=true;
    delivered=store.read(0,size).slice().buffer;
    return delivered;
  }

  return {
    feed, finish,
    get confirmedFrames() { return confirmed; },
    get resumeOffset() { return confirmed*2; },
    get bufferedFrames() { return buffered; },
    get hasPendingByte() { return pending!==null; },
    get sealed() { return isSealed; },
    get done() { return done; },
  };
}
