import { readBlock } from './read-block.js';
import { fromPcm } from './pcm-scale.js';
import { getCode } from './nibble.js';
import { advance } from './predictor.js';

// 从块种子独立恢复整条整数 PCM 组件轨（不依赖相邻块）。
// 窗口解码也必须先从帧 0 的种子顺序推进，因此任意子区间的结果都与
// 整段解码的同帧切片逐值一致。
export function decodeIntegerBlock(buffer,record) {
  const state=readBlock(buffer,record);
  const values=new Int32Array(record.count);
  for (let frame=0; frame<record.count; frame++) {
    values[frame]=frame===0 ? state.value : advance(state,getCode(state.payload,frame-1));
  }
  return values;
}

export function decodeBlock(buffer,record,begin,end,destination) {
  const values=decodeIntegerBlock(buffer,record);
  const after=Math.min(record.count,end-record.start);
  const start=Math.max(0,begin-record.start);
  for (let frame=start; frame<after; frame++) {
    destination[record.start+frame-begin]=fromPcm(values[frame]);
  }
}
