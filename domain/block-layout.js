import { payloadSize } from './nibble.js';

export const blockLengths = Object.freeze([64,128,256,512,1024]);
// 块字节布局与旧版一致：种子 2 + 参数字 2 + 四位残差净荷 + 校验 2。
// 斜坡模式所需的斜率与步长索引全部打包进参数字，不额外占用字节。
export function blockBytes(frames) { return 6 + payloadSize(frames); }

export function indexBlocks(frames, blockFrames, headerSize) {
  let offset=headerSize;
  const index=[];
  for (let start=0; start<frames; start+=blockFrames) {
    const count=Math.min(blockFrames,frames-start);
    const bytes=blockBytes(count);
    index.push({ start, count, offset, bytes });
    offset+=bytes;
  }
  return { index, size:offset };
}
