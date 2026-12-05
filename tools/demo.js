import assert from 'node:assert/strict';
import { demoSource } from '../domain/demo-source.js';
import { encode } from '../domain/encode.js';
import { fromSource,audition,openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { bitBudget } from '../domain/bit-budget.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';
import { stitch, createStitchEditor } from '../domain/stitch.js';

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
  stitch() {
    const rate=16000;
    const blockA=encode(demoSource(),256);
    const tone={ rate, samples:Float32Array.from({ length:4096 },(_,i)=>.3*Math.sin(2*Math.PI*440*i/rate)+.1*Math.sin(2*Math.PI*880*i/rate)) };
    const blockB=encode(tone,128);
    const a=openBlocks(blockA), b=openBlocks(blockB);
    // 切点都可能落在块中间：A[250,520) = 边块6 + 整砖256 + 边块8；
    // B[100,900) = 边块28 + 六块完整128 + 边块4；A[0,256) 恰好一整块。
    const pieces=[
      { file:a, begin:250, end:520, name:'合成带切口' },
      { file:b, begin:100, end:900, name:'440Hz跨块' },
      { file:a, begin:0, end:256, name:'合成带整砖' },
    ];
    const result=stitch(pieces);
    const total=270+800+256;
    assert.equal(result.file.frames,total);
    assert.equal(result.plan.blocks.length,12);
    assert.equal(result.plan.preservedBlocks,8);
    assert.equal(result.plan.edgeBlocks,4);
    assert.deepEqual(result.plan.junctions.map(j=>j.at),[270,1070]);
    let cursor=0;
    for (const record of result.file.index) { assert.equal(record.start,cursor); cursor+=record.count; }
    assert.equal(cursor,total);
    // 完整保留的旧块：编码负载逐字节一致，解码波形逐样值一致。
    result.plan.blocks.forEach((block,i)=>{
      if (block.kind!=='copy') return;
      const rec=result.file.index[i];
      const sourceFile=block.sourceBuffer===blockA?a:b;
      const sourceRecord=sourceFile.index[block.sourceRecord];
      assert.deepEqual(new Uint8Array(result.buffer,rec.offset,rec.bytes),new Uint8Array(block.sourceBuffer,block.sourceOffset,block.bytes));
      assert.deepEqual(decode(result.file,rec.start,rec.start+rec.count).samples,decode(sourceFile,sourceRecord.start,sourceRecord.start+sourceRecord.count).samples);
    });
    // 剪接点前后直接定位，与从头播放的同段切片完全相同；重开交付件同样成立。
    const linear=decode(result.file).samples;
    for (const [begin,end] of [[0,1],[250,290],[269,271],[238,302],[1060,1080],[1069,1071],[1054,1086],[1300,1326]]) {
      assert.deepEqual(decode(result.file,begin,end).samples,linear.subarray(begin,end));
    }
    const reopened=openBlocks(result.buffer);
    assert.deepEqual(decode(reopened,238,302).samples,decode(reopened).samples.subarray(238,302));
    const external=openSession(result.buffer);
    assert.equal(audition(external,1070-16,1070+16).quality,null);
    // 误选不同采样率或非法区间：编辑台保留上一份可用成品。
    const editor=createStitchEditor(pieces);
    const good=editor.apply();
    const goodBuffer=editor.result.buffer;
    const other=encode({ rate:22050, samples:Float32Array.from({ length:512 },(_,i)=>Math.sin(i/3)) },64);
    assert.throws(()=>editor.apply([...pieces,{ file:openBlocks(other), begin:0, end:512 }]),/采样率/);
    assert.throws(()=>editor.apply([{ file:a, begin:10, end:a.frames+1 }]),/区间/);
    assert.throws(()=>editor.apply([{ file:a, begin:100, end:50 }]),/区间/);
    assert.throws(()=>editor.apply([]),/至少/);
    assert.equal(editor.result.buffer,goodBuffer);
    assert.equal(editor.result.file.frames,total);
    assert.equal(editor.audition(260,280).samples.length,20);
    return { frames:total, blocks:result.file.index.length, copied:result.plan.preservedBlocks, reencodedEdges:result.plan.edgeBlocks, junctions:[270,1070], copiedPayloadBytes:result.plan.preservedBytes, reopen:true, seekConsistent:true, transactional:true };
  },
};
const id=process.argv[2];
if (id && !(id in cases)) throw new Error('未知演示场景。');
console.log(JSON.stringify(Object.fromEntries((id ? [id] : Object.keys(cases)).map(key=>[key,cases[key]()]))));
