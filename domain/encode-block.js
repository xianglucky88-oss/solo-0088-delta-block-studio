import { seedInteger } from './initial-seed.js';
import { toPcm } from './pcm-scale.js';
import { chooseCode } from './quantizer.js';
import { advance } from './predictor.js';
import { putCode } from './nibble.js';
import { checksum } from './block-checksum.js';

// 把整数 PCM 组件轨编码为一个标准差分音块（4 字节块头 + 四位差分
// 载荷 + 2 字节校验）。单声道与立体声配对块共用此格式，保证原有
// DAB1 音块字节布局与解码路径不变。
export function encodeIntegerBlock(values, output) {
  const view=new DataView(output.buffer,output.byteOffset,output.byteLength);
  const state=seedInteger(values);
  view.setInt16(0,state.value,true);
  view.setUint16(2,state.step,true);
  const payload=output.subarray(4,-2);
  for (let i=1; i<values.length; i++) {
    const code=chooseCode(values[i],state.value,state.step);
    putCode(payload,i-1,code);
    advance(state,code);
  }
  view.setUint16(view.byteLength-2,checksum(output.subarray(0,-2)),true);
}

export function encodeBlock(samples, output) {
  const values=Int32Array.from(samples,toPcm);
  encodeIntegerBlock(values,output);
}
