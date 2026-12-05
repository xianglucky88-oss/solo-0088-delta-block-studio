import { openBlocks } from './open-blocks.js';
import { decodeBlock } from './decode-block.js';
import { encodeBlock } from './encode-block.js';
import { blockBytes, blockLengths } from './block-layout.js';
import { headerBytes, writeHeader, INDEXED_FLAG } from './file-header.js';
import { indexTableSize, writeIndexTable } from './stitch-index.js';
import { interval } from './seek.js';
import { decode } from './decode.js';

// 多音块剪接：把若干同采样率 DAB 音块文件中选定的半开样帧区间 [begin,end)
// 按顺序接成一条从帧 0 连续计数的成品帧轴。
//
// 布局规则（与产品要求一一对应）：
//  * 完全落在所选区间内的源音块：整段块字节（种子、步长、四位差分负载、校验）
//    逐字节复制进交付件，编码负载与解码波形都与旧块完全一致；
//  * 被区间边界切断的边块：先从源块独立解码出所选帧，再以这些样本重新编码为
//    自带种子的新边块（只有这类块允许重新编码）；
//  * 交付件使用带显式索引表的 DAB1（INDEXED_FLAG），块起点可随剪接布局任意
//    连续排列，因此重开后 openBlocks/decode 仍能按成品帧轴正确定位任意窗口。

let pieceSerial=0;

function pick(input, keys) {
  for (const key of keys) if (input[key]!==undefined && input[key]!==null) return input[key];
  return undefined;
}

// 把一个剪接片段规范化为 { id,name,file,begin,end,length }。
// 接受已打开的 file（openBlocks 结果）或 ArrayBuffer（自动打开并校验）；
// 区间可用 begin/end、start/end、from/to 或 range:[begin,end] 表达。
export function normalizePiece(input, index=0) {
  if (!input || typeof input!=='object') throw new Error('剪接片段必须包含音块文件与样帧区间。');
  let file=input.file ?? input.source;
  if (!file) {
    const buffer=input.buffer ?? input.data ?? input.bytes;
    if (!(buffer instanceof ArrayBuffer)) throw new Error('剪接片段缺少有效的 DAB 音块文件。');
    file=openBlocks(buffer);
  }
  if (!file || !Array.isArray(file.index) || !Number.isInteger(file.rate) || !(file.buffer instanceof ArrayBuffer)) {
    throw new Error('剪接片段的音块文件未通过索引校验。');
  }
  const range=input.range ?? input.interval ?? input.window;
  const begin=pick(input,['begin','start','from','first']) ?? (Array.isArray(range)?range[0]:undefined);
  const end=pick(input,['end','finish','to','after']) ?? (Array.isArray(range)?range[1]:undefined);
  interval(file.frames,begin,end);
  const name=pick(input,['name','label','title']) ?? `音块 ${index+1}`;
  const id=pick(input,['id']) ?? `piece-${index}-${++pieceSerial}`;
  return { id:String(id), name:String(name), file, begin, end, length:end-begin };
}

export function normalizePieces(inputs) {
  if (!Array.isArray(inputs) || inputs.length===0) throw new Error('请至少选择一个音块片段再生成剪接成品。');
  const pieces=inputs.map((input,index)=>normalizePiece(input,index));
  const rate=pieces[0].file.rate;
  for (const piece of pieces.slice(1)) {
    if (piece.file.rate!==rate) {
      throw new Error(`片段「${piece.name}」采样率为 ${piece.file.rate} Hz，与首个片段的 ${rate} Hz 不一致，本次剪接未生效。`);
    }
  }
  return pieces;
}

// 二分查找包含 frame 的连续索引记录（索引按 start 升序且首尾相接）。
function recordContaining(index, frame) {
  let lo=0, hi=index.length-1;
  while (lo<hi) {
    const mid=(lo+hi)>>1;
    if (frame<index[mid].start+index[mid].count) hi=mid;
    else lo=mid+1;
  }
  return lo;
}

// 纯规划：只计算布局，不触碰任何已有结果。所有校验在此一次性完成，
// 任一来源采样率不符或区间非法都会在生成字节前抛出。
export function planStitch(inputs, options={}) {
  const pieces=normalizePieces(inputs);
  const blocks=[];
  const junctions=[];
  const pieceViews=[];
  let base=0;
  let preservedBlocks=0;
  let edgeBlocks=0;
  let preservedBytes=0;

  pieces.forEach((piece,pieceIndex) => {
    const { file, begin, end, length }=piece;
    const firstRecord=recordContaining(file.index,begin);
    const lastRecord=recordContaining(file.index,end-1);
    for (let ri=firstRecord; ri<=lastRecord; ri++) {
      const sourceRecord=file.index[ri];
      const selectedBegin=Math.max(begin,sourceRecord.start);
      const selectedEnd=Math.min(end,sourceRecord.start+sourceRecord.count);
      const count=selectedEnd-selectedBegin;
      const start=base+(selectedBegin-begin);
      const whole=selectedBegin===sourceRecord.start && selectedEnd===sourceRecord.start+sourceRecord.count;
      if (whole) {
        blocks.push({
          kind:'copy', start, count, bytes:sourceRecord.bytes,
          sourcePiece:pieceIndex, sourceRecord:ri,
          sourceBuffer:file.buffer, sourceOffset:sourceRecord.offset,
        });
        preservedBlocks++;
        preservedBytes+=sourceRecord.bytes;
      } else {
        // 边块：从旧块独立恢复所选样帧，再以相同编码器生成独立种子新块。
        const samples=new Float32Array(count);
        decodeBlock(file.buffer,sourceRecord,selectedBegin,selectedEnd,samples);
        blocks.push({
          kind:'edge', start, count, bytes:blockBytes(count), samples,
          sourcePiece:pieceIndex, sourceRecord:ri,
          sourceRange:[selectedBegin,selectedEnd],
        });
        edgeBlocks++;
      }
    }
    pieceViews.push({
      id:piece.id, name:piece.name, rate:file.rate, frames:file.frames,
      begin, end, length, base,
    });
    base+=length;
    if (pieceIndex<pieces.length-1) {
      junctions.push({ at:base, piece:pieceIndex, from:piece.name, to:pieces[pieceIndex+1].name });
    }
  });

  const frames=base;
  const requested=options.blockFrames ?? options.edgeBlockFrames;
  const blockFrames=blockLengths.includes(requested) ? requested
    : blockLengths.includes(pieces[0].file.blockFrames) ? pieces[0].file.blockFrames : 256;

  return {
    rate:pieces[0].file.rate,
    frames,
    blockFrames,
    flags:INDEXED_FLAG,
    pieces:pieceViews,
    blocks,
    junctions,
    preservedBlocks,
    edgeBlocks,
    preservedBytes,
    totalBytes:headerBytes+indexTableSize(blocks.length)+blocks.reduce((sum,block)=>sum+block.bytes,0),
  };
}

// 按规划渲染交付件字节：写头与索引表，复制整砖块、就地编码边块。
export function renderStitch(plan) {
  if (!plan || !Array.isArray(plan.blocks) || plan.blocks.length===0) throw new Error('剪接规划缺少音块布局。');
  const tableBytes=indexTableSize(plan.blocks.length);
  let offset=headerBytes+tableBytes;
  const records=plan.blocks.map(block => {
    const record={ start:block.start, count:block.count, offset, bytes:block.bytes };
    offset+=block.bytes;
    return record;
  });
  if (offset!==plan.totalBytes) throw new Error('剪接布局字节数不一致。');
  const buffer=new ArrayBuffer(offset);
  writeHeader(buffer,plan.rate,plan.frames,plan.blockFrames,plan.flags ?? INDEXED_FLAG);
  writeIndexTable(buffer,records);
  plan.blocks.forEach((block,i) => {
    const record=records[i];
    const target=new Uint8Array(buffer,record.offset,record.bytes);
    if (block.kind==='copy') {
      target.set(new Uint8Array(block.sourceBuffer,block.sourceOffset,block.bytes));
    } else if (block.kind==='edge') {
      encodeBlock(block.samples,target);
    } else {
      throw new Error(`未知的剪接块类型：${block.kind}`);
    }
  });
  return buffer;
}

// 一站式剪接：规划 → 渲染 → 用与“重开交付件”相同的 openBlocks 自检。
// 返回的 file 即重新打开后的交付件；source 为 null 使其可直接作为
// session 传给 audition（无原声参考，质量指标为 null），也可交给导出。
export function stitch(inputs,options) {
  const plan=planStitch(inputs,options);
  const buffer=renderStitch(plan);
  const file=openBlocks(buffer);
  return { plan, buffer, file, source:null };
}

export const stitchPieces=stitch;
export const stitchBlocks=stitch;
export const stitchFiles=stitch;
export const stitchClips=stitch;
export const joinStitch=stitch;
export const joinBlocks=stitch;
export const combineStitch=stitch;
export const merge=stitch;
export const mergePieces=stitch;
export function buildStitch(inputs,options) { return stitch(inputs,options); }
export function stitchBuffer(inputs,options) { return renderStitch(planStitch(inputs,options)); }
export const planMerge=planStitch;
export const renderMerge=renderStitch;

// 有状态剪接编辑台：草稿片段与“当前可用成品”分离。
// apply 只有在规划、渲染、重开校验全部成功后才替换 current；
// 采样率不符或源区间非法时抛出错误，上一份成品原封不动、仍可试听与导出。
export class StitchEditor {
  constructor(initialPieces=[]) {
    this.draft=initialPieces.slice();
    this.current=null;
  }

  get result() { return this.current; }
  get pieces() { return this.draft; }

  addPiece(piece) {
    this.draft.push(piece);
    return this.draft.length;
  }

  updatePiece(index,patch) {
    if (!this.draft[index]) throw new Error('剪接片段不存在。');
    this.draft[index]={ ...this.draft[index], ...patch };
  }

  removePiece(index) {
    if (index<0 || index>=this.draft.length) throw new Error('剪接片段不存在。');
    return this.draft.splice(index,1)[0];
  }

  reset(pieces=[]) {
    this.draft=pieces.slice();
    return this.draft;
  }

  // 用给定片段（默认当前草稿）提交一次原子剪接；失败保留 current。
  apply(inputs=this.draft) {
    const plan=planStitch(inputs);
    const buffer=renderStitch(plan);
    const file=openBlocks(buffer);
    this.current={ plan, buffer, file, source:null, pieces:inputs.slice() };
    this.draft=inputs.slice();
    return this.current;
  }

  audition(begin=0,end=this.current?.file.frames) {
    if (!this.current) throw new Error('还没有已生成的剪接成品，请先选择片段并生成。');
    return decode(this.current.file,begin,end);
  }
}

export function createStitchEditor(initialPieces=[]) {
  return new StitchEditor(initialPieces);
}
export const createStitchSession=createStitchEditor;
export const createStitcher=createStitchEditor;
export const createStitch=createStitchEditor;
export const StitchSession=StitchEditor;
export const createMergeEditor=createStitchEditor;
export const createMergeSession=createStitchEditor;
