// 附件制件：同时拿到旧 DAB 与原始单声道 WAV，沿用旧 DAB 的块长按现有
// 方式重新编码 WAV；重编码结果必须与旧 DAB 逐字节相同，否则拒绝制件并
// 提示换回配套素材。附件容器的全部实际字节计入操作者给定上限。

import { openBlocks } from './open-blocks.js';
import { monoSource } from './mono-source.js';
import { encode } from './encode.js';
import { toPcm } from './pcm-scale.js';
import { fnv1a64, hex64 } from './hash.js';
import { serializeAttachment, toArrayBuffer } from './attach-format.js';

export class AttachmentLimitError extends Error {
  constructor(actualBytes, limit) {
    super(`附件实际交付 ${actualBytes} 字节，超过操作者给定的上限 ${limit} 字节；本次制件失败，原 DAB 与上次已备好的附件保持不变。`);
    this.name = 'AttachmentLimitError';
    this.actualBytes = actualBytes;
    this.limit = limit;
  }
}

export function bytesEqual(left, right) {
  if (left.byteLength !== right.byteLength) return false;
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function normalizeRanges(ranges, frames) {
  if (!Array.isArray(ranges) || ranges.length === 0) {
    throw new Error('至少填写一个保护区间；帧号从 0 开始，含起点、不含终点。');
  }
  return ranges.map((range, index) => {
    const begin = range?.begin;
    const end = range?.end;
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end > frames || begin >= end) {
      throw new Error(`第 ${index + 1} 个保护区间无效：须为 0 ≤ 起点 < 终点 ≤ ${frames} 的整数帧号（含起点、不含终点）。`);
    }
    return { begin, end };
  });
}

export function makeAttachment({ dab, wav, ranges, limit } = {}) {
  if (dab == null || wav == null) {
    throw new Error('制作附件需要同时提供旧 DAB 和与其配套的原始 WAV。');
  }
  const dabBuffer = toArrayBuffer(dab);
  const wavBuffer = toArrayBuffer(wav);

  const dabFile = openBlocks(dabBuffer);
  const source = monoSource(wavBuffer);
  const checkedRanges = normalizeRanges(ranges, dabFile.frames);

  // 沿用旧 DAB 的块长，按当前编码方式重编码 WAV，并与旧 DAB 逐字节比对。
  const reencoded = encode(source, dabFile.blockFrames);
  if (!bytesEqual(dabBuffer, reencoded)) {
    throw new Error('用旧 DAB 的块长把 WAV 按现有方式重新编码后，结果与旧 DAB 不是逐字节相同。请换回与这份 DAB 配套的原始 WAV，不要套用同规格的另一份录音。');
  }

  const intervals = checkedRanges.map(({ begin, end }) => {
    const samples = new Int16Array(end - begin);
    for (let frame = begin; frame < end; frame++) {
      samples[frame - begin] = toPcm(source.samples[frame]);
    }
    return { begin, end, samples };
  });

  const fingerprint = fnv1a64(new Uint8Array(dabBuffer));
  const bytes = serializeAttachment({
    rate: dabFile.rate,
    frames: dabFile.frames,
    blockFrames: dabFile.blockFrames,
    dabBytes: dabBuffer.byteLength,
    fingerprint,
  }, intervals);

  const size = bytes.byteLength;
  if (limit !== undefined && limit !== null) {
    if (!Number.isInteger(limit) || limit < 0) throw new Error('字节上限须为非负整数。');
    if (size > limit) throw new AttachmentLimitError(size, limit);
  }

  return {
    bytes,
    size,
    limit: limit ?? null,
    fingerprint: hex64(fingerprint),
    dabBytes: dabBuffer.byteLength,
    intervals: intervals.map(({ begin, end, samples }) => ({ begin, end, count: samples.length })),
  };
}
