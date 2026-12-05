import { demoSource } from './demo-source.js';
import { encode } from './encode.js';
import { indexBlocks } from './block-layout.js';
import { headerBytes } from './file-header.js';

export const rescueCaseKinds = Object.freeze(['middle-block', 'length-gap', 'truncated-tail']);

/**
 * 用内置合成带编码一份完好 DAB，再施加可复现的损坏，供抢救演示与自检使用。
 * - middle-block：总长度不变，翻转中段某个音块的载荷字节（校验失败，范围可按索引确认）。
 * - length-gap：在中段删除一段字节，块边界整体错位，后段可重同步但原帧位置不可证明。
 * - truncated-tail：文件末尾被截短，严格长度校验失败。
 */
export function buildRescueCase(kind = 'middle-block', options = {}) {
  const source = demoSource();
  const healthy = encode(source, 256);
  const { index } = indexBlocks(source.samples.length, 256, headerBytes);

  if (kind === 'middle-block') {
    const blockIndex = options.blockIndex ?? Math.floor(index.length / 2);
    const target = index[blockIndex];
    const buffer = healthy.slice(0);
    const bytes = new Uint8Array(buffer);
    // 改写载荷首字节的低 nibble（第 1 个差分码），只破坏该块校验，不动头部与布局长度。
    bytes[target.offset + 4] ^= 0x01;
    return {
      kind,
      name: '中段坏块（长度完好）',
      source,
      healthy,
      buffer,
      target: { ...target, index: blockIndex },
    };
  }

  if (kind === 'length-gap') {
    const blockIndex = options.blockIndex ?? Math.floor(index.length * 0.4);
    const cutAt = index[blockIndex].offset + 10;
    const remove = options.remove ?? 37;
    const sourceBytes = new Uint8Array(healthy);
    const buffer = new ArrayBuffer(healthy.byteLength - remove);
    const out = new Uint8Array(buffer);
    out.set(sourceBytes.subarray(0, cutAt), 0);
    out.set(sourceBytes.subarray(cutAt + remove), cutAt);
    return {
      kind,
      name: '中段长度缺损（字节缺口）',
      source,
      healthy,
      buffer,
      gap: { blockIndex, cutAt, remove },
    };
  }

  if (kind === 'truncated-tail') {
    const remove = options.remove ?? 1;
    if (remove >= healthy.byteLength) throw new Error('截断长度超出文件。');
    return {
      kind,
      name: '末尾截断（长度不符）',
      source,
      healthy,
      buffer: healthy.slice(0, healthy.byteLength - remove),
      truncate: remove,
    };
  }

  throw new Error(`未知抢救样例：${kind}`);
}
