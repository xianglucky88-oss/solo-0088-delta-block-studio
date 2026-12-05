import { readHeader, headerBytes } from './file-header.js';
import { indexStereoSegments } from './stereo-layout.js';
import { readBlock } from './read-block.js';
import { representationFromTag } from './representation.js';

// 打开并完整校验 DAB2 双声道容器：
//  - 头必须是 DAB2 / 两声道 / 合法元数据；
//  - 文件长度必须与段配对布局一致（截断或缺失配对块在此拒绝）；
//  - 每段标记必须是可解码的 lr/ms；
//  - 两个配对组件块都要通过各自的校验和、步长与填充位检查。
// 任一失败都抛出带领域含义的错误，调用方不得用损坏容器替换当前会话。
export function openStereoBlocks(buffer, meta = readHeader(buffer)) {
  if (meta.format !== 'dab2' || meta.channels !== 2) {
    throw new Error('需要 DAB2 双声道音块容器。');
  }
  const { index, size } = indexStereoSegments(meta.frames, meta.blockFrames, headerBytes);
  if (size !== buffer.byteLength) {
    throw new Error('立体声容器长度与段配对布局不符，可能存在缺失配对块或截断。');
  }

  for (let i = 0; i < index.length; i++) {
    const record = index[i];
    const tag = new Uint8Array(buffer, record.tagOffset, 2)[0];
    const mode = representationFromTag(tag); // 未知标记在此抛出“无法解码的表示”
    const reserved = new Uint8Array(buffer, record.tagOffset, 2)[1];
    if (reserved !== 0) throw new Error(`起始帧 ${record.start} 的段保留标记无效。`);

    try {
      readBlock(buffer, record.a);
      readBlock(buffer, record.b);
    } catch (error) {
      throw new Error(`第 ${i + 1} 段（起始帧 ${record.start}，表示 ${mode}）的配对音块无法读取：${error.message}`);
    }
    record.tag = tag;
    record.mode = mode;
  }

  return { ...meta, index, segments: index, buffer };
}

export const openStereo = openStereoBlocks;
export const readStereoContainer = openStereoBlocks;
