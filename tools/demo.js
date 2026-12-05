import assert from 'node:assert/strict';
import { demoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { encodeRangeContainer } from '../domain/range-container.js';
import { openRangeDelivery } from '../domain/range-open.js';
import { memoryRangeSource, fileRangeSource } from '../domain/range-source.js';
import { auditionRange } from '../domain/range-audition.js';
import { verifyRangeRecording } from '../domain/range-verify.js';
import { RangeSession } from '../domain/range-session.js';
import { RANGE_HEADER_BYTES } from '../domain/range-format.js';

const source=demoSource(), session=fromSource(source,256), file=session.file;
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

  // ---- DABX 字节范围交付格式 ----
  async rangeOpen() {
    const buffer=encodeRangeContainer(source,256);
    const source0=memoryRangeSource(buffer);
    const delivery=await openRangeDelivery(source0);
    assert.equal(delivery.frames,file.frames);
    assert.equal(delivery.records.length,file.index.length);
    assert.equal(source0.reads.length,2,'打开只能读头与索引两个范围');
    assert.equal(source0.reads[0].length,RANGE_HEADER_BYTES);
    assert.equal(source0.reads[1].offset,RANGE_HEADER_BYTES);
    assert.equal(source0.reads[1].length,delivery.indexLength);
    assert.equal(delivery.records[1].start,256);
    assert.equal(delivery.records.at(-1).count,173);
    return { format:'DABX', blocks:delivery.records.length, openedRanges:source0.reads.length, openedBytes:source0.reads.reduce((sum,r)=>sum+r.length,0), fileBytes:buffer.byteLength };
  },
  async rangeSeek() {
    const delivery=await openRangeDelivery(memoryRangeSource(encodeRangeContainer(source,256)));
    const short=await auditionRange(delivery,0,17); // 十几帧的短片段，落在首块
    assert.equal(short.blocks,1);
    assert.deepEqual(short.samples,decode(file,0,17).samples);
    assert.equal(short.readRanges[0].offset,delivery.records[0].offset);
    const cross=await auditionRange(delivery,251,268); // 17 帧且跨过 256 块界
    assert.equal(cross.blocks,2);
    assert.deepEqual(cross.samples,decode(file,251,268).samples);
    assert.deepEqual(cross.blockIndexes,[0,1]);
    assert.equal(cross.readBytes,delivery.records[0].bytes+delivery.records[1].bytes);
    const totalBlockBytes=delivery.records.reduce((sum,r)=>sum+r.bytes,0);
    assert(cross.readBytes<totalBlockBytes,'短试听不得读取整条录音的音块');
    return { shortBlocks:short.blocks, shortBytes:short.readBytes, crossBlocks:cross.blocks, crossBytes:cross.readBytes, allBlockBytes:totalBlockBytes };
  },
  async rangeFarBad() {
    const buffer=encodeRangeContainer(source,256);
    const rangeSource=memoryRangeSource(buffer);
    const delivery=await openRangeDelivery(rangeSource);
    const bad=delivery.records[100]; // 远处坏块：帧 25600–25855
    new Uint8Array(buffer)[bad.offset+12]^=1; // 破坏该块负载首字节
    const near=await auditionRange(delivery,0,17);
    assert.equal(near.blocks,1);
    assert(!rangeSource.reads.some(r=>r.offset===bad.offset),'远处坏块的范围从未被短试听读取');
    await assert.rejects(auditionRange(delivery,bad.start,bad.start+17),error=>{
      assert.equal(error.reason,'checksum');
      assert.equal(error.blockIndex,100);
      assert.equal(error.range.start,25600);
      return /校验和不符/.test(error.message);
    });
    const report=await verifyRangeRecording(delivery);
    assert.equal(report.ok,false);
    assert.equal(report.failures.length,1);
    assert.equal(report.failures[0].index,100);
    assert.equal(report.verifiedCount,file.index.length-1);
    // 会话状态：失败不覆盖上次已证实的试听，且状态区分区间/整条。
    const sessionRange=new RangeSession(delivery,source);
    const good=await sessionRange.audition(0,17);
    assert.equal(sessionRange.wholeVerified,false);
    await assert.rejects(sessionRange.audition(25600,25617));
    assert.equal(sessionRange.lastAudition,good);
    assert.equal(sessionRange.lastAudition.samples[0],good.samples[0]);
    assert.equal(sessionRange.lastError.blockIndex,100);
    await sessionRange.checkAll();
    assert.equal(sessionRange.wholeVerified,false);
    return { nearAudition:'完成且只读首块', badBlock:'#100 帧25600–25855 已定位', fullCheckFailures:report.failures.length };
  },
  async rangeSwap() {
    const buffer=encodeRangeContainer(source,256);
    const delivery=await openRangeDelivery(memoryRangeSource(buffer));
    const a=delivery.records[2], b=delivery.records[3];
    assert.equal(a.bytes,b.bytes); // 两个满块编码等长
    const swapped=buffer.slice(0);
    const bytes=new Uint8Array(swapped);
    const blockA=bytes.slice(a.offset,a.offset+a.bytes);
    const blockB=bytes.slice(b.offset,b.offset+b.bytes);
    bytes.set(blockB,a.offset); // 目录 #3 的位置现在放着属于 #2 时间位置的完整块
    bytes.set(blockA,b.offset);
    const swappedDelivery=await openRangeDelivery(memoryRangeSource(swapped));
    await assert.rejects(auditionRange(swappedDelivery,b.start,b.start+17),error=>{
      assert.equal(error.reason,'frame-range','错位块自身校验通过，必须由帧范围绑定拒绝');
      assert.equal(error.blockIndex,3);
      assert(/另一时间位置/.test(error.message)&&/512–767/.test(error.message)&&/768–1023/.test(error.message));
      return true;
    });
    await assert.rejects(auditionRange(swappedDelivery,a.start,a.start+17),error=>error.reason==='frame-range');
    return '校验通过但属于另一时间位置的音块已拒绝';
  },
  async rangeIndexCorrupt() {
    const indexDamaged=encodeRangeContainer(source,256);
    new Uint8Array(indexDamaged,RANGE_HEADER_BYTES,1)[0]^=1; // 破坏索引首字节
    await assert.rejects(openRangeDelivery(memoryRangeSource(indexDamaged)),/索引校验失败/);
    const headerDamaged=encodeRangeContainer(source,256);
    new Uint8Array(headerDamaged)[10]^=1; // 破坏头内采样率字段（头校验先拦下）
    await assert.rejects(openRangeDelivery(memoryRangeSource(headerDamaged)),/容器头校验失败/);
    const truncated=encodeRangeContainer(source,256).slice(0,100);
    await assert.rejects(openRangeDelivery(memoryRangeSource(truncated)),/超出|不完整|长度/);
    return '索引、头部与截断均被拒绝';
  },
  async rangeCheckHealthy() {
    const delivery=await openRangeDelivery(memoryRangeSource(encodeRangeContainer(source,256)));
    const report=await verifyRangeRecording(delivery);
    assert.equal(report.ok,true);
    assert.equal(report.verifiedCount,file.index.length);
    const sessionRange=new RangeSession(delivery);
    await sessionRange.checkAll();
    assert.equal(sessionRange.wholeVerified,true);
    assert.equal(sessionRange.verifiedCount,file.index.length);
    return { wholeVerified:true, blocks:report.total };
  },
  async rangeFileSource() {
    const buffer=encodeRangeContainer(source,256);
    const dabxFile=new File([buffer],'archive.dabx',{ type:'application/octet-stream' });
    const rangeSource=fileRangeSource(dabxFile);
    const delivery=await openRangeDelivery(rangeSource);
    const clip=await auditionRange(delivery,300,316); // 16 帧
    assert.equal(clip.blocks,1);
    assert.deepEqual(clip.samples,decode(file,300,316).samples);
    assert.equal(rangeSource.reads.length,3,'头、索引、一个音块各一次范围读取');
    return { name:rangeSource.name, rangeReads:rangeSource.reads.length };
  },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
const ids=id ? [id] : Object.keys(cases);
const entries=await Promise.all(ids.map(async key=>[key,await cases[key]()]));
console.log(JSON.stringify(Object.fromEntries(entries)));
