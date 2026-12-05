import assert from 'node:assert/strict';
import { demoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { rescueOpen, readRescueRange, rescueRangeManifest, FRAME_KIND } from '../domain/rescue.js';
import { buildRescueCase } from '../domain/rescue-sample.js';

const source=demoSource(), session=fromSource(source,256), file=session.file;
const cases={
  wav() { const wav=writeWave(source.rate,[source.samples]); assert.equal(monoSource(wav).samples.length,source.samples.length); assert.throws(()=>monoSource(writeWave(source.rate,[source.samples,source.samples]))); return wav.byteLength; },
  encode() { const output=encode(source,256); assert.deepEqual(output,file.buffer); assert(bitBudget(file).ratio>3); return bitBudget(file); },
  index() { assert.equal(file.index[1].start,256); assert.equal(file.index.at(-1).count,173); return file.index.at(-1); },
  seek() { const fragment=decode(file,251,273); assert.equal(fragment.blocks,2); assert.deepEqual(fragment.samples,decode(file).samples.slice(251,273)); return fragment.samples.length; },
  seed() { const begin=256*20; const result=decode(file,begin,begin+1); assert(Math.abs(result.samples[0]-source.samples[begin])<1/32768); return result.samples[0]; },
  partial() { const result=decode(file,file.frames-2,file.frames); assert.equal(result.blocks,1); assert.deepEqual(result.samples,decode(file).samples.slice(-2)); return result.samples.length; },
  corrupt() { const damaged=file.buffer.slice(0); new Uint8Array(damaged)[file.index[3].offset+4]^=1; assert.throws(()=>openBlocks(damaged),/校验/); assert.throws(()=>openBlocks(damaged.slice(0,-1)),/长度/); return '错误音块及截断已拒绝'; },
  rescue() {
    const c=buildRescueCase('middle-block');
    const healthy=decode(openBlocks(c.healthy)).samples;
    assert.throws(()=>openBlocks(c.buffer),/校验/);
    const r=rescueOpen(c.buffer);
    assert.equal(r.lengthDamaged,false);
    assert.equal(r.fills.length,1);
    const fill=r.fills[0];
    assert.equal(fill.start,c.target.start);
    assert.equal(fill.end,c.target.start+c.target.count);
    assert.equal(fill.frames,c.target.count);
    assert.equal(r.fragments.length,0);
    for (let i=0;i<r.frames;i++) {
      if (i>=fill.start && i<fill.end) assert.equal(r.timeline.samples[i],0,'确认坏块必须补等长静音');
      else assert.ok(Math.abs(r.timeline.samples[i]-healthy[i])<1e-7,`好块必须留在原帧位：${i}`);
    }
    assert.equal(r.timeline.kinds[fill.start],FRAME_KIND.FILLED);
    assert.equal(r.timeline.kinds[fill.start-1],FRAME_KIND.VERIFIED);
    assert.equal(r.timeline.kinds[fill.end],FRAME_KIND.VERIFIED);
    const head=readRescueRange(r,0,256);
    assert.equal(head.counts.verified,256);
    assert.equal(head.counts.trueSilence,256,'首块是录音自带真静音，不得计作补静音');
    const window=readRescueRange(r,fill.start-30,fill.end+12);
    assert.equal(window.counts.filled,256);
    assert.equal(window.counts.verified,42);
    assert.equal(window.samples.length,298);
    const wav=monoSource(writeWave(r.rate,[window.samples]));
    assert.deepEqual(wav.samples,window.samples);
    const manifest=rescueRangeManifest(window);
    assert.equal(manifest.counts.filled,256);
    assert.ok(manifest.regions.some(region=>region.kind==='filled'));
    return { mode:'middle-block', badBlock:`#${fill.index}@${fill.start}-${fill.end}`, verifiedBlocks:r.verifiedBlockCount, fillFrames:fill.frames, rangeCounts:window.counts };
  },
  'rescue-length'() {
    const c=buildRescueCase('length-gap');
    const healthy=decode(openBlocks(c.healthy)).samples;
    assert.throws(()=>openBlocks(c.buffer),/长度/);
    const r=rescueOpen(c.buffer);
    const k=c.gap.blockIndex, frontier=k*256;
    assert.equal(r.lengthDamaged,true);
    assert.equal(r.verifiedBlockCount,k,'缺口之前的规范好块仍在原帧位');
    assert.equal(r.uncertainRanges.length,1);
    assert.equal(r.uncertainRanges[0].start,frontier);
    assert.equal(r.uncertainRanges[0].end,r.frames);
    assert.equal(r.fragments.length,1);
    const fragment=r.fragments[0];
    assert.equal(fragment.positionProven,false);
    assert.equal(fragment.start,null,'后段位置不可证明时不得给帧位');
    const expectedTail=healthy.subarray((k+1)*256);
    assert.equal(fragment.frames,expectedTail.length);
    assert.deepEqual(fragment.samples,expectedTail,'后段可单独恢复且样值正确');
    assert.deepEqual(r.timeline.samples.subarray(0,frontier),healthy.subarray(0,frontier));
    assert.ok(r.timeline.samples.subarray(frontier).every(value=>value===0));
    assert.ok(r.timeline.kinds.subarray(frontier).every(kind=>kind===FRAME_KIND.UNCERTAIN));
    const span=readRescueRange(r,frontier,r.frames);
    assert.equal(span.counts.uncertain,r.frames-frontier);
    assert.equal(span.counts.verified,0);
    const wav=monoSource(writeWave(r.rate,[fragment.samples]));
    assert.deepEqual(wav.samples,fragment.samples,'片段可单独导出');
    const cross=readRescueRange(r,frontier-100,frontier+50);
    assert.equal(cross.counts.verified,100);
    assert.equal(cross.counts.uncertain,50);
    return { mode:'length-gap', removedBytes:c.gap.remove, provenFrames:frontier, uncertainRange:`${frontier}-${r.frames}`, fragment:{ id:fragment.id, frames:fragment.frames, blocks:fragment.blockCount, offset:fragment.offset } };
  },
  'rescue-truncate'() {
    const c=buildRescueCase('truncated-tail');
    assert.throws(()=>openBlocks(c.buffer),/长度/);
    const r=rescueOpen(c.buffer);
    const last=r.index.at(-1);
    assert.equal(r.lengthDamaged,true);
    assert.equal(r.verifiedBlockCount,r.index.length-1);
    assert.equal(r.uncertainRanges[0].start,last.start);
    assert.equal(r.uncertainRanges[0].end,r.frames);
    assert.equal(r.fragments.length,0);
    const healthy=decode(openBlocks(c.healthy)).samples;
    assert.deepEqual(r.timeline.samples.subarray(0,last.start),healthy.subarray(0,last.start));
    return { mode:'truncated-tail', removedBytes:c.truncate, provenBlocks:r.verifiedBlockCount, uncertainRange:`${last.start}-${r.frames}` };
  },
  'rescue-healthy'() {
    const c=buildRescueCase('middle-block');
    const r=rescueOpen(c.healthy);
    const all=decode(openBlocks(c.healthy)).samples;
    assert.equal(r.lengthDamaged,false);
    assert.equal(r.fills.length,0);
    assert.equal(r.uncertainRanges.length,0);
    assert.equal(r.fragments.length,0);
    assert.equal(r.verifiedBlockCount,r.index.length);
    assert.deepEqual(r.timeline.samples,all);
    return { mode:'healthy-through-rescue', blocks:r.index.length, frames:r.frames };
  },
  quality() { const result=audition(session,3000,16000); assert(result.quality.rms<.03); assert(result.quality.peak>0); return result.quality; },
  external() { const imported=openSession(file.buffer); assert.equal(audition(imported,0,100).quality,null); return imported.file.frames; },
  export() { const take=audition(session,3001,7400); const wav=monoSource(writeWave(file.rate,[take.samples])); assert.deepEqual(wav.samples,take.samples); assert.throws(()=>decode(file,20,20)); return wav.samples.length; },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key=>[key,cases[key]()]))));
