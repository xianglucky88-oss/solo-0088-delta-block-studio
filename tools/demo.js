import assert from 'node:assert/strict';
import { demoSource, stereoDemoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { decodeStereo, decodeChannel } from '../domain/stereo-decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { encodeStereo } from '../domain/stereo-encode.js';
import { stereoMetrics } from '../domain/quality.js';

const source=demoSource(), session=fromSource(source,256), file=session.file;
const stereoSourceData=stereoDemoSource();
const stereoSession=fromSource(stereoSourceData,256,{ mode:'auto' });
const stereoFile=stereoSession.file;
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

  // 双声道按段 LR/MS：自动选择、声道身份、跨切换区间一致性、满幅范围。
  stereo() {
    assert.equal(stereoFile.format,'dab2');
    assert.equal(stereoFile.channels,2);
    assert.equal(stereoFile.index.length,Math.ceil(stereoSourceData.frames/256));
    const modes={ lr:0, ms:0 };
    for (const segment of stereoFile.index) modes[segment.mode]++;
    assert.equal(stereoFile.index[0].mode,'ms');   // 左右完全相同的段
    assert.equal(stereoFile.index[8].mode,'ms');   // 明显反相的段
    const full=decodeStereo(stereoFile);
    assert.equal(full.left.length,stereoSourceData.frames);
    assert.equal(full.right.length,stereoSourceData.frames);
    // 从表示切换后的样帧开始、只查右声道，都必须等于整段解码切片。
    const begin=256*8+17, end=256*12;
    const windowed=decodeStereo(stereoFile,begin,end);
    assert.deepEqual(windowed.right,full.right.slice(begin,end));
    assert.deepEqual(windowed.left,full.left.slice(begin,end));
    assert.deepEqual(decodeChannel(stereoFile,'right',begin,end),full.right.slice(begin,end));
    // 极端反相满幅段（第 24 段）不得被中间计算削平。
    const peakFrame=256*24;
    assert(full.right[peakFrame] < -0.9, `反相右峰异常：${full.right[peakFrame]}`);
    assert(Math.abs(full.right[peakFrame]-stereoSourceData.right[peakFrame])<0.02);
    const metrics=stereoMetrics(stereoSourceData.left,stereoSourceData.right,full.left,full.right);
    assert(metrics.rms<0.02, `立体声整体 RMS ${metrics.rms}`);
    const budget=bitBudget(stereoFile);
    assert.equal(budget.blocks,stereoFile.index.length*2);
    return { frames:stereoFile.frames, segments:stereoFile.index.length, modes, bytes:budget.bytes, bitsPerSample:Number(budget.bitsPerSample.toFixed(2)), rms:Number(metrics.rms.toFixed(6)), peak:Number(metrics.peak.toFixed(4)), extremeRight:Number(full.right[peakFrame].toFixed(6)) };
  },

  // 显式 MS 计划 + 极端 PCM 组合的端到端范围覆盖与随机访问一致性。
  'stereo-ms'() {
    const frames=256*4;
    const left=new Float32Array(frames), right=new Float32Array(frames);
    for (let s=0; s<4; s++) for (let i=0;i<256;i++) {
      const f=s*256+i;
      if (s===1) { left[f]=1; right[f]=-1; }          // 反相高峰
      else if (s===3) { left[f]=-1; right[f]=1; }     // 另一极性
      else { const v=.5*Math.sin(2*Math.PI*220*f/16000); left[f]=v; right[f]=s===0?v:-v; }
    }
    const src={ rate:16000, channels:2, tracks:[left,right], left, right, frames };
    const buffer=encodeStereo(src,256,{ plan:['lr','ms','ms','lr'] });
    const opened=openBlocks(buffer);
    assert.deepEqual(opened.index.map(r=>r.mode),['lr','ms','ms','lr']);
    const full=decodeStereo(opened);
    const k1=256; const k2=256*3;
    assert.equal(full.right[k1],-1);
    assert.ok(full.left[k2] > -1.0001 && full.left[k2] < -0.999);
    const begin=256+31, end=256*4;
    assert.deepEqual(decodeChannel(opened,'right',begin,end),full.right.slice(begin,end));
    assert.throws(()=>decodeStereo(opened,10,10),/样帧范围/);
    return { msExtremeRightAtSeg1:full.right[k1], swappedExtremeLeftAtSeg3:full.left[k2], windowFrames:end-begin };
  },

  // 损坏的立体声容器：未知表示标记与缺失配对块都必须拒绝。
  'stereo-corrupt'() {
    const data=stereoDemoSource();
    const buffer=encodeStereo(data,256,{ mode:'auto' });
    const opened=openBlocks(buffer);
    const badTag=buffer.slice(0);
    new Uint8Array(badTag)[opened.index[4].tagOffset]=42;
    assert.throws(()=>openBlocks(badTag),/无法解码的声道表示/);
    const last=opened.index.at(-1);
    const missingPair=buffer.slice(0,buffer.byteLength-last.b.bytes);
    assert.throws(()=>openBlocks(missingPair),/长度|配对/);
    const badChecksum=buffer.slice(0);
    new Uint8Array(badChecksum)[opened.index[2].a.offset+4]^=1;
    assert.throws(()=>openBlocks(badChecksum),/校验/);
    return '未知表示、缺失配对块与配对块校验失败均已拒绝';
  },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key=>[key,cases[key]()]))));
