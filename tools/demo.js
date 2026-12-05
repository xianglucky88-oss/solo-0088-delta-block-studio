import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { toPcm } from '../domain/pcm-scale.js';
import { blockBytes } from '../domain/block-layout.js';
import { createRecorder } from '../domain/recorder.js';
import { recoverRecorder } from '../domain/recover.js';
import { openFileStore } from './file-store.js';

const source=demoSource(), session=fromSource(source,256), file=session.file;

const pcm=(()=>{ const bytes=new Uint8Array(source.samples.length*2); const view=new DataView(bytes.buffer); source.samples.forEach((sample,index)=>view.setInt16(index*2,toPcm(sample),true)); return bytes; })();

function prng(seed) {
  let state=seed|0;
  return ()=>{ state=(Math.imul(state,1103515245)+12345)|0; return (state>>>0)/4294967296; };
}
function batchSizes(seed) {
  const rnd=prng(seed);
  return ()=>1+Math.floor(rnd()*2999);
}
function withRig(run) {
  const dir=mkdtempSync(join(tmpdir(),'dab-record-'));
  const rig={ open:()=>openFileStore(join(dir,'take.dabj')) };
  try { return run(rig); } finally { rmSync(dir,{recursive:true,force:true}); }
}
function pour(rec,from,to,nextSize,observe=()=>{}) {
  for (let pos=from; pos<to;) {
    const n=Math.min(nextSize(),to-pos);
    rec.feed(pcm.subarray(pos,pos+n));
    observe(rec);
    pos+=n;
  }
}
function crashing(store,when) {
  let blockSeen=false;
  return { ...store,
    write(offset,bytes) {
      const hit=when(offset,bytes,blockSeen);
      if (offset>=16) blockSeen=true;
      if (hit) throw new Error('模拟断电');
      store.write(offset,bytes);
    } };
}

const cases={
  wav() { const wav=writeWave(source.rate,[source.samples]); assert.equal(monoSource(wav).samples.length,source.samples.length); assert.throws(()=>monoSource(writeWave(source.rate,[source.samples,source.samples]))); return wav.byteLength; },
  encode() { const output=encode(source,256); assert.deepEqual(output,file.buffer); assert(bitBudget(file).ratio>3); return bitBudget(file); },
  index() { assert.equal(file.index[1].start,256); assert.equal(file.index.at(-1).count,173); return file.index.at(-1); },
  seek() { const fragment=decode(file,251,273); assert.equal(fragment.blocks,2); assert.deepEqual(fragment.samples,decode(file).samples.slice(251,273)); return fragment.samples.length; },
  seed() { const begin=256*20; const result=decode(file,begin,begin+1); assert(Math.abs(result.samples[0]-source.samples[begin])<1/32768); return result.samples[0]; },
  partial() { const result=decode(file,file.frames-2,file.frames); assert.equal(result.blocks,1); assert.deepEqual(result.samples,decode(file).samples.slice(-2)); return result.samples.length; },
  corrupt() { const damaged=file.buffer.slice(0); new Uint8Array(damaged)[file.index[3].offset+4]^=1; assert.throws(()=>openBlocks(damaged),/校验/); assert.throws(()=>openBlocks(damaged.slice(0,-1)),/长度/); return '错误音块及截断已拒绝'; },
  quality() { const result=audition(session,3000,16000); assert(result.quality.rms<.03); assert(result.quality.peak>0); return result.quality; },
  external() { const imported=openSession(file.buffer); assert.equal(audition(imported,0,100).quality,null); return imported.file.frames; },
  export() { const take=audition(session,3001,7400); const wav=monoSource(writeWave(file.rate,[take.samples])); assert.deepEqual(wav.samples,take.samples); assert.throws(()=>decode(file,20,20)); return wav.samples.length; },
  stream() {
    const main=withRig(rig=>{
      const store=rig.open();
      const rec=createRecorder(store,source.rate,256);
      let peak=0;
      pour(rec,0,pcm.length,batchSizes(7),()=>{ peak=Math.max(peak,rec.bufferedFrames); });
      assert(peak<256 && !rec.hasPendingByte);
      assert.throws(()=>openBlocks(store.read(0,store.byteLength()).slice().buffer),/DAB1/);
      const product=rec.finish();
      assert.deepEqual(product,file.buffer);
      store.close();
      return { 成品字节:product.byteLength, 峰值缓冲帧:peak };
    });
    withRig(rig=>{
      const store=rig.open();
      const rec=createRecorder(store,source.rate,256);
      rec.feed(pcm.subarray(0,3));
      assert(rec.hasPendingByte);
      assert.throws(()=>rec.finish(),/样帧不完整/);
      store.close();
    });
    withRig(rig=>{
      const store=rig.open();
      const rec=createRecorder(store,source.rate,256);
      const bulk=new Uint8Array(65536), cap=source.rate*15*2;
      for (let sent=0; sent<cap; sent+=bulk.length) rec.feed(bulk.subarray(0,Math.min(bulk.length,cap-sent)));
      assert.throws(()=>rec.feed(new Uint8Array(2)),/时长上限/);
      rec.finish();
      assert(rec.done);
      store.close();
    });
    return main;
  },
  resume() {
    const halfSample=withRig(rig=>{
      let store=rig.open();
      let rec=createRecorder(store,source.rate,256);
      pour(rec,0,20000*2+1,batchSizes(11));
      assert(rec.hasPendingByte);
      store.close();
      store=rig.open();
      rec=recoverRecorder(store);
      assert.equal(rec.confirmedFrames,19968);
      assert.equal(rec.resumeOffset,39936);
      const confirmed=rec.confirmedFrames;
      pour(rec,rec.resumeOffset,pcm.length,batchSizes(13));
      const product=rec.finish();
      store.close();
      assert.deepEqual(product,file.buffer);
      return confirmed;
    });
    const halfChunk=withRig(rig=>{
      let store=rig.open();
      let rec=createRecorder(store,source.rate,256);
      pour(rec,0,768,batchSizes(17));
      assert.equal(rec.confirmedFrames,256);
      assert.equal(rec.bufferedFrames,128);
      store.close();
      store=rig.open();
      rec=recoverRecorder(store);
      assert.equal(rec.confirmedFrames,256);
      assert.equal(rec.resumeOffset,512);
      assert.equal(store.byteLength(),16+blockBytes(256));
      const resumeAt=rec.resumeOffset;
      pour(rec,rec.resumeOffset,pcm.length,batchSizes(19));
      const product=rec.finish();
      store.close();
      assert.deepEqual(product,file.buffer);
      return resumeAt;
    });
    const commitGap=withRig(rig=>{
      let store=rig.open();
      let commits=0;
      const flaky=crashing(store,(offset,bytes,blockSeen)=>{
        if (offset===0 && blockSeen) { commits+=1; return commits===2; }
        return false;
      });
      let rec=createRecorder(flaky,source.rate,256);
      assert.throws(()=>rec.feed(pcm.subarray(0,1024)),/模拟断电/);
      store.close();
      store=rig.open();
      assert.equal(store.byteLength(),16+2*blockBytes(256));
      rec=recoverRecorder(store);
      assert.equal(rec.confirmedFrames,256);
      assert.equal(rec.resumeOffset,512);
      assert.equal(store.byteLength(),16+blockBytes(256));
      pour(rec,rec.resumeOffset,pcm.length,batchSizes(23));
      const product=rec.finish();
      store.close();
      assert.deepEqual(product,file.buffer);
      return commits;
    });
    return { 半样帧确认帧:halfSample, 半音块接续字节:halfChunk, 提交间隙断电:commitGap };
  },
  deliver() {
    const fullBlocks=Math.floor(source.samples.length/256)*256;
    const outcome=withRig(rig=>{
      let store=rig.open();
      const flaky=crashing(store,(offset,bytes)=>offset===0 && bytes[0]===0x44 && bytes[3]===0x31);
      let rec=createRecorder(flaky,source.rate,256);
      pour(rec,0,pcm.length,batchSizes(29));
      assert.throws(()=>rec.finish(),/模拟断电/);
      store.close();
      store=rig.open();
      assert.throws(()=>openBlocks(store.read(0,store.byteLength()).slice().buffer),/DAB1/);
      rec=recoverRecorder(store);
      assert(rec.sealed && !rec.done);
      assert.equal(rec.confirmedFrames,source.samples.length);
      assert.throws(()=>rec.feed(pcm.subarray(0,2)),/结束/);
      const product=rec.finish();
      assert.deepEqual(product,file.buffer);
      assert.equal(rec.finish(),product);
      store.close();
      store=rig.open();
      const again=recoverRecorder(store);
      assert(again.done);
      assert.deepEqual(again.finish(),file.buffer);
      store.close();
      const tail=file.index.at(-1), productFile=openBlocks(product), rnd=prng(20261205);
      const begin=tail.start+Math.floor(rnd()*(tail.count-1));
      const end=begin+1+Math.floor(rnd()*(tail.start+tail.count-begin));
      const take=decode(productFile,begin,end);
      assert.equal(take.blocks,1);
      assert.deepEqual(take.samples,decode(file,begin,end).samples);
      return { 试听窗口:[begin,end], 尾块帧数:tail.count };
    });
    withRig(rig=>{
      let store=rig.open();
      const flaky=crashing(store,(offset,bytes)=>offset===0 && bytes[3]===0x4A && bytes[14]===1);
      let rec=createRecorder(flaky,source.rate,256);
      pour(rec,0,pcm.length,batchSizes(31));
      assert.throws(()=>rec.finish(),/模拟断电/);
      store.close();
      store=rig.open();
      assert.equal(store.byteLength(),file.buffer.byteLength);
      rec=recoverRecorder(store);
      assert.equal(rec.confirmedFrames,fullBlocks);
      assert.equal(rec.resumeOffset,fullBlocks*2);
      assert.equal(store.byteLength(),16+(fullBlocks/256)*blockBytes(256));
      pour(rec,rec.resumeOffset,pcm.length,batchSizes(37));
      const product=rec.finish();
      store.close();
      assert.deepEqual(product,file.buffer);
    });
    return outcome;
  },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key=>[key,cases[key]()]))));
