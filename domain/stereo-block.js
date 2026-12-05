// 立体声配对组件块的薄入口：DAB2 的每个段含两个标准差分音块，
// 这里把整数组件轨的块级编解码与段布局集中暴露给测试/上层模块。
export { encodeIntegerBlock, encodeBlock } from './encode-block.js';
export { decodeIntegerBlock, decodeBlock } from './decode-block.js';
export { encodeComponents, decodeComponents } from './mid-side.js';
export {
  segmentBytes,
  componentBlockBytes,
  segmentTagBytes,
  indexStereoSegments,
  indexStereo,
} from './stereo-layout.js';

import { encodeIntegerBlock } from './encode-block.js';
import { decodeIntegerBlock } from './decode-block.js';

// 语义别名：对一条整数 PCM 组件轨编码/解码一个独立音块。
export const encodeComponentBlock = encodeIntegerBlock;
export const decodeComponentBlock = decodeIntegerBlock;
