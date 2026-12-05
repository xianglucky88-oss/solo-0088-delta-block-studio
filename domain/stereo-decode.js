import { interval, seekBlocks } from './seek.js';
import { decodeIntegerBlock } from './decode-block.js';
import { decodeComponents } from './mid-side.js';
import { representationFromTag } from './representation.js';

// 解码 DAB2 容器的指定样帧区间 [begin,end)。
//
// 一致性保证：每个段都是独立种子的配对块，解码时始终从块首种子顺序
// 恢复整条组件轨，再按该段标记做一次纯逐帧逆变换；窗口只影响写出
// 的帧范围。因此：
//   decodeStereo(file,b,e).right === decodeStereo(file).right.slice(b,e)
// 对任意 b/e、对只取单声道、以及从表示切换后的任意样帧开始都成立。
export function decodeStereo(file, begin = 0, end = file.frames) {
  interval(file.frames, begin, end);
  const segments = seekBlocks(file, begin, end);
  const left = new Float32Array(end - begin);
  const right = new Float32Array(end - begin);
  const modes = [];
  let componentBlocks = 0;

  for (const segment of segments) {
    const mode = segment.mode
      ?? representationFromTag(new Uint8Array(file.buffer, segment.tagOffset, 2)[0]);
    const recordA = segment.a ?? segment.blocks?.[0] ?? segment;
    const recordB = segment.b ?? segment.blocks?.[1] ?? segment;
    const componentA = decodeIntegerBlock(file.buffer, recordA);
    const componentB = decodeIntegerBlock(file.buffer, recordB);
    const restored = decodeComponents(componentA, componentB, mode);
    modes.push(mode);
    componentBlocks += 2;

    const localStart = Math.max(0, begin - segment.start);
    const localEnd = Math.min(segment.count, end - segment.start);
    for (let frame = localStart; frame < localEnd; frame++) {
      const outputIndex = segment.start + frame - begin;
      // 宽整数逆变换结果在此才归一化到应用的浮点 PCM 约定。
      left[outputIndex] = restored.left[frame] / 32768;
      right[outputIndex] = restored.right[frame] / 32768;
    }
  }

  return { left, right, tracks: [left, right], blocks: componentBlocks, segments: segments.length, modes };
}

// 只解码一个声道；channel 可取 'left'/'right'、'l'/'r'、0/1。
export function decodeChannel(file, channel, begin = 0, end = file.frames) {
  const result = decodeStereo(file, begin, end);
  const name = typeof channel === 'number' ? (channel === 1 ? 'right' : 'left') : String(channel).toLowerCase();
  if (name === 'right' || name === 'r' || name === '1') return result.right;
  if (name === 'left' || name === 'l' || name === '0') return result.left;
  throw new Error(`未知声道：${channel}`);
}

export const decodeRightChannel = (file, begin, end) => decodeChannel(file, 'right', begin, end);
export const decodeLeftChannel = (file, begin, end) => decodeChannel(file, 'left', begin, end);
export const decodeRight = decodeRightChannel;
export const decodeLeft = decodeLeftChannel;
export const decodeStereoRange = decodeStereo;
