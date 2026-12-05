import assert from 'node:assert/strict';
import { demoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { buildDiagnosis, scopeSelection } from '../domain/junction-diagnosis.js';
import { clickFixtureSource, CLICK_FIXTURE } from '../domain/click-fixture.js';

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
  click() {
    // 规定素材：从零计数 193 帧；第 63..191 帧为 16 位尺度 4096，其余为 0。
    // 与界面“载入 193 帧核对素材”按钮共用 domain/click-fixture.js。
    const { frames, blockFrames, minChange:threshold, pcmLevel:level, rate } = CLICK_FIXTURE;
    const fixture = clickFixtureSource().samples;
    const dab=encode({ rate, samples:fixture },blockFrames);
    const artifactBytes=Buffer.from(dab);
    const diagnosed=openSession(dab,{ rate, samples:fixture });
    const report=buildDiagnosis(diagnosed,threshold);
    assert.equal(report.available,true);
    assert.equal(report.frames,frames);
    assert.equal(report.blockFrames,blockFrames);

    // 第 63→64 帧：原声在该对完全平坦，压缩却在块界重启处产生 4040 跳变，
    // 连续预测对照把跳变削到 112 —— 必须标记为重启归因异常。
    const key=report.junctions.find(e=>e.i===63 && e.j===64);
    assert.ok(key,'缺少第 63→64 帧块界证据');
    assert.equal(key.boundary,true);
    assert.equal(key.blockIndex,1);
    assert.equal(key.verdict,'restart-click');
    assert.equal(key.attributed,true);
    assert.equal(key.compressed.delta,4040);
    assert.equal(key.compressed.left,56);
    assert.equal(key.compressed.right,level);
    assert.equal(key.original.delta,0);
    assert.equal(key.control.delta,112);
    assert.equal(key.controlBelowThreshold,true);

    // 第 191→192 帧：原声自身有 4096 突降，可核对但不得同样标记。
    const drop=report.junctions.find(e=>e.i===191 && e.j===192);
    assert.ok(drop,'缺少第 191→192 帧块界证据');
    assert.equal(drop.verdict,'source-change');
    assert.equal(drop.attributed,false);
    assert.equal(drop.original.delta,level);
    assert.equal(drop.compressed.delta,level);

    // 中间块界 127→128 两侧都是 4096，压缩无跳变。
    assert.equal(report.junctions.find(e=>e.i===127 && e.j===128).verdict,'quiet');
    assert.deepEqual(report.counts,{ boundaries:3, restartClick:1, sourceChange:1, intraBlockJump:0, quietBoundary:1, reportablePairs:2 });

    // 换一个仍覆盖两处的选区 [50,193)：共同保留的对给出完全相同的证据与判断。
    const reselection=scopeSelection(report,50,frames);
    assert.equal(reselection.status,'ok');
    assert.deepEqual(reselection.rows.find(e=>e.i===63),key);
    assert.deepEqual(reselection.rows.find(e=>e.i===191),drop);
    assert.deepEqual(reselection.attributed.map(e=>e.pairLabel),['第 63 → 64 帧']);
    assert.deepEqual(reselection.sourceChanges.map(e=>e.pairLabel),['第 191 → 192 帧']);

    // 全尾选区按原声实际长度 193（含第 192 帧），三轨都有真实样值。
    const full=scopeSelection(report,0,frames);
    assert.equal(full.frameCount,193);
    assert.equal(full.pairCount,192);
    for (const track of ['comp','original','control']) {
      assert.equal(report[track].float.length, track==='original' ? fixture.length : frames);
      const slice=report[track].float.subarray(0,frames);
      assert.equal(slice.length,frames);
    }
    assert.equal(report.original.pcm[192],0);
    assert.equal(report.comp.pcm[192],0);
    const tailWav=monoSource(writeWave(rate,[report.comp.float.subarray(0,frames)]));
    assert.equal(tailWav.samples.length,frames);
    assert.equal(tailWav.samples[192],0);

    // 只框进一个样帧（第 63 帧）：证据不足，不产生任何成对判断。
    const single=scopeSelection(report,63,64);
    assert.equal(single.status,'insufficient');
    assert.equal(single.frameCount,1);
    assert.equal(single.pairCount,0);
    assert.equal(single.rows.length,0);

    // 选区只保留接头一侧（[64,193) 不含第 63 帧）时，不得把半对当作证据。
    const oneSided=scopeSelection(report,64,frames);
    assert.ok(!oneSided.rows.some(e=>e.i===63));
    assert.ok(oneSided.rows.some(e=>e.i===191));

    // 诊断全程只读压缩字节，原压缩成品逐字节不变且仍可打开校验。
    assert.deepEqual(Buffer.from(diagnosed.file.buffer),artifactBytes);
    assert.doesNotThrow(()=>openBlocks(diagnosed.file.buffer));
    assert.equal(fixture[63],level/32768);

    // 只打开压缩件、没有原声：试听正常，归因不可用并给出原因。
    const external=openSession(dab);
    const noReference=buildDiagnosis(external,threshold);
    assert.equal(noReference.available,false);
    assert.equal(noReference.reason,'missing-original');
    const heard=decode(external.file,0,frames);
    assert.equal(heard.samples.length,frames);
    assert.equal(audition(external,60,frames).quality,null);

    return {
      fixture:{ zeroBasedFrames:frames, highFrames:'63..191', pcmLevel:level, blockFrames, minChange:threshold },
      keyBoundary:{ pair:'63→64', verdict:key.verdict, attributed:key.attributed, compressedDelta:key.compressed.delta, originalDelta:key.original.delta, controlDelta:key.control.delta },
      realTransient:{ pair:'191→192', verdict:drop.verdict, attributed:drop.attributed, compressedDelta:drop.compressed.delta, originalDelta:drop.original.delta },
      reselection:{ range:'[50,193)', sameEvidence:true, attributed:reselection.attributed.map(e=>e.pairLabel), excluded:reselection.sourceChanges.map(e=>e.pairLabel) },
      singleFrameSelection:{ range:'[63,64)', status:single.status, pairs:single.pairCount },
      oneSidedEdgeExcluded:true,
      tailAuditionFrames:tailWav.samples.length,
      artifactUnchanged:true,
      compressedOnly:{ auditionFrames:heard.samples.length, attributionAvailable:noReference.available },
    };
  },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key=>[key,cases[key]()]))));
