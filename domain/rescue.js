import { interval } from './seek.js';
import { readHeader, headerBytes } from './file-header.js';
import { indexBlocks, blockBytes } from './block-layout.js';
import { readBlock } from './read-block.js';
import { decodeBlock } from './decode-block.js';

// 抢救时间轴上每一帧的出处。
export const FRAME_KIND = Object.freeze({
  VERIFIED: 1, // 校验通过的好块解码样本（样本本身可能为 0，即录音自带真静音）
  FILLED: 2,   // 已确认坏块范围，按等长补入的静音
  UNCERTAIN: 3,// 长度损坏导致原样帧位置无法证明，只作标记，不冒充音频
});

export const KIND_NAME = Object.freeze({
  [FRAME_KIND.VERIFIED]: '已验证样本',
  [FRAME_KIND.FILLED]: '补的静音',
  [FRAME_KIND.UNCERTAIN]: '位置不确定',
});

function probeRecord(buffer, record) {
  if (!Number.isInteger(record.offset) || record.offset < 0
    || !Number.isInteger(record.bytes) || record.bytes < 6
    || record.offset + record.bytes > buffer.byteLength) {
    const available = Math.max(0, buffer.byteLength - record.offset);
    return {
      status: 'short',
      reason: `音块位于字节 ${record.offset}，需要 ${record.bytes} 字节，该处仅剩 ${available} 字节。`,
    };
  }
  try {
    readBlock(buffer, record);
    return { status: 'good', reason: null };
  } catch (error) {
    return { status: 'invalid', reason: error?.message ?? String(error) };
  }
}

function decodeAt(buffer, record) {
  const samples = new Float32Array(record.count);
  // 以块内局部帧号解码：record.start 置 0，目标数组按局部帧下标写入。
  decodeBlock(buffer, { start: 0, count: record.count, offset: record.offset, bytes: record.bytes }, 0, record.count, samples);
  return samples;
}

function tryBlockAt(buffer, offset, count) {
  const bytes = blockBytes(count);
  if (offset < 0 || offset + bytes > buffer.byteLength) return null;
  const record = { start: 0, count, offset, bytes };
  try {
    readBlock(buffer, record);
  } catch {
    return null;
  }
  return { offset, count, bytes };
}

/**
 * 在原始字节流中重新同步、逐个寻找能通过本块校验的独立音块。
 * 不依赖头部索引给出的偏移：长度损坏后块边界可能整体错位。
 * 完整块恒为 blockFrames 帧；文件末尾的短块按头部声明的尾块帧数在 EOF 锚定处补找。
 */
export function scanResyncedBlocks(buffer, blockFrames, frames) {
  const fullBytes = blockBytes(blockFrames);
  const tailCount = frames % blockFrames || blockFrames;
  const hits = [];
  const seen = new Set();
  const add = (hit) => {
    if (!hit || seen.has(hit.offset)) return;
    seen.add(hit.offset);
    hits.push(hit);
  };

  let cursor = headerBytes;
  const lastFullStart = buffer.byteLength - fullBytes;
  while (cursor <= lastFullStart) {
    const hit = tryBlockAt(buffer, cursor, blockFrames);
    if (hit) {
      add(hit);
      cursor += fullBytes; // 命中一个完整块后按其定长继续，避免在块内逐字节误扫
      continue;
    }
    cursor += 1;
  }

  // 尾块可能是短块且恰好结束于文件末尾。
  const tailOffset = buffer.byteLength - blockBytes(tailCount);
  add(tryBlockAt(buffer, tailOffset, tailCount));

  return hits.sort((a, b) => a.offset - b.offset);
}

function mergeAdjacentRanges(entries) {
  const ranges = [];
  for (const entry of entries) {
    const last = ranges.at(-1);
    if (last && last.end === entry.start) {
      last.end = entry.end;
      last.frames += entry.frames;
      last.indices.push(entry.index);
      last.reasons.push(entry.reason);
    } else {
      ranges.push({
        start: entry.start, end: entry.end, frames: entry.frames,
        indices: [entry.index], reasons: [entry.reason],
      });
    }
  }
  for (const range of ranges) {
    range.reason = range.reasons.find(Boolean) ?? '音块无法通过校验。';
    delete range.reasons;
  }
  return ranges;
}

function buildFragments(buffer, looseHits, rate) {
  const groups = [];
  for (const hit of looseHits) {
    const lastGroup = groups.at(-1);
    const previous = lastGroup?.blocks.at(-1);
    if (previous && previous.offset + previous.bytes === hit.offset) {
      lastGroup.blocks.push(hit);
    } else {
      groups.push({ blocks: [hit] });
    }
  }
  return groups.map((group, position) => {
    const frames = group.blocks.reduce((sum, block) => sum + block.count, 0);
    const samples = new Float32Array(frames);
    let written = 0;
    for (const block of group.blocks) {
      const part = decodeAt(buffer, block);
      samples.set(part, written);
      written += part.length;
    }
    return {
      id: `F${position + 1}`,
      rate,
      // 关键纪律：重同步找回的后段只有物理顺序，没有可证明的原样帧位置。
      start: null,
      end: null,
      positionProven: false,
      offset: group.blocks[0].offset,
      byteLength: group.blocks.reduce((sum, block) => sum + block.bytes, 0),
      frames,
      blockCount: group.blocks.length,
      blocks: group.blocks.map((block) => ({ offset: block.offset, bytes: block.bytes, count: block.count })),
      samples,
      note: '该片段由校验通过的独立音块重同步拼接，可单独试听/导出；但长度损坏使其在原时间轴上的样帧位置无法证明，未平移放入主时间轴。',
    };
  });
}

/**
 * 显式抢救打开。与 openBlocks 的严格路径不同：
 * - 头部仍须可读（头部损坏无法建立任何时间轴）；
 * - 长度与头部布局一致时，校验失败的规范音块范围被确认，按等长静音补齐；
 * - 长度不一致时，规范偏移上不能验证的区间一律标记为不确定，绝不把重同步后段平移上轴；
 * - 重同步找到的游离好块作为可单独交付的片段返回，位置为 null。
 */
export function rescueOpen(buffer) {
  const meta = readHeader(buffer);
  const { index, size: expectedSize } = indexBlocks(meta.frames, meta.blockFrames, headerBytes);
  const actualLength = buffer.byteLength;
  const lengthDamaged = actualLength !== expectedSize;

  const records = index.map((record, index) => {
    const probe = probeRecord(buffer, record);
    return { ...record, index, status: probe.status, reason: probe.reason };
  });

  const samples = new Float32Array(meta.frames);
  const kinds = new Uint8Array(meta.frames);
  const fills = [];
  const uncertainEntries = [];
  const issues = [];
  let verifiedBlockCount = 0;

  records.forEach((record) => {
    const start = record.start;
    const end = record.start + record.count;
    if (record.status === 'good') {
      // 以全时间轴窗口 (0, frames) 解码，decodeBlock 会把样本写到 record.start+frame。
      decodeBlock(buffer, record, 0, meta.frames, samples);
      kinds.fill(FRAME_KIND.VERIFIED, start, end);
      verifiedBlockCount += 1;
      return;
    }
    if (!lengthDamaged) {
      // 总长度与布局完全相符，记录偏移与帧范围都是确定的：坏块范围可确认。
      kinds.fill(FRAME_KIND.FILLED, start, end);
      fills.push({
        index: record.index, start, end, frames: record.count,
        offset: record.offset, bytes: record.bytes, reason: record.reason,
      });
      issues.push({ code: 'confirmed-bad-block', blockIndex: record.index, start, end, message: record.reason });
    } else {
      // 长度损坏：规范偏移可能已整体错位，不能把该区间当成已确认坏块去补静音。
      kinds.fill(FRAME_KIND.UNCERTAIN, start, end);
      uncertainEntries.push({
        index: record.index, start, end, frames: record.count, reason: record.reason,
      });
      issues.push({ code: 'length-corruption', blockIndex: record.index, start, end, message: record.reason });
    }
  });

  const uncertainRanges = mergeAdjacentRanges(uncertainEntries);

  const timelineRegions = [];
  for (let frame = 0; frame < meta.frames;) {
    const kind = kinds[frame];
    let end = frame + 1;
    while (end < meta.frames && kinds[end] === kind) end += 1;
    timelineRegions.push({
      start: frame, end,
      kind: kind === FRAME_KIND.VERIFIED ? 'verified' : kind === FRAME_KIND.FILLED ? 'filled' : 'uncertain',
      frameKind: kind,
    });
    frame = end;
  }

  // 重同步扫描：命中但不与任何“规范位置上的好块”重合的，才是游离可恢复片段。
  const hits = scanResyncedBlocks(buffer, meta.blockFrames, meta.frames);
  const canonicalByOffset = new Map(records.map((record) => [record.offset, record]));
  const looseHits = hits.filter((hit) => {
    const canonical = canonicalByOffset.get(hit.offset);
    return !(canonical && canonical.bytes === hit.bytes && canonical.status === 'good');
  });
  const fragments = buildFragments(buffer, looseHits, meta.rate);

  if (lengthDamaged) {
    issues.unshift({
      code: 'length-mismatch',
      message: `文件实际 ${actualLength} 字节，头部布局要求 ${expectedSize} 字节；错位区间的原样帧位置无法证明。`,
    });
  }

  return {
    mode: 'rescue',
    rate: meta.rate,
    frames: meta.frames,
    blockFrames: meta.blockFrames,
    buffer,
    index: records,
    expectedSize,
    actualLength,
    lengthDamaged,
    timeline: { samples, kinds, regions: timelineRegions },
    regions: timelineRegions,
    fills,
    uncertainRanges,
    fragments,
    issues,
    verifiedBlockCount,
    badBlockCount: fills.length,
    uncertainBlockCount: records.filter((record) => record.status !== 'good').length,
  };
}

function countKinds(kinds, samples) {
  const counts = { verified: 0, trueSilence: 0, filled: 0, uncertain: 0 };
  for (let i = 0; i < kinds.length; i += 1) {
    if (kinds[i] === FRAME_KIND.VERIFIED) {
      counts.verified += 1;
      if (samples[i] === 0) counts.trueSilence += 1;
    } else if (kinds[i] === FRAME_KIND.FILLED) {
      counts.filled += 1;
    } else if (kinds[i] === FRAME_KIND.UNCERTAIN) {
      counts.uncertain += 1;
    }
  }
  return counts;
}

function clipRanges(ranges, begin, end) {
  return ranges
    .filter((range) => range.start < end && range.end > begin)
    .map((range) => ({ ...range, start: Math.max(range.start, begin), end: Math.min(range.end, end) }));
}

/**
 * 按样帧窗口读取抢救时间轴。返回的 samples 与普通解码窗口一样对齐 [begin,end)，
 * 但额外携带逐帧出处与区间清单，供试听标注、波形底色和导出清单使用。
 */
export function readRescueRange(rescue, begin = 0, end = rescue.frames) {
  interval(rescue.frames, begin, end);
  const length = end - begin;
  const samples = rescue.timeline.samples.subarray(begin, end).slice();
  const kinds = rescue.timeline.kinds.subarray(begin, end).slice();
  const regions = rescue.timeline.regions
    .filter((region) => region.start < end && region.end > begin)
    .map((region) => ({ ...region, start: Math.max(region.start, begin), end: Math.min(region.end, end) }));
  const counts = countKinds(kinds, samples);
  const fills = clipRanges(rescue.fills, begin, end).map((fill) => ({ ...fill }));
  const uncertainRanges = clipRanges(rescue.uncertainRanges, begin, end);
  const verifiedBlocks = rescue.index.filter(
    (record) => record.status === 'good' && record.start < end && record.start + record.count > begin,
  ).length;
  return {
    rate: rescue.rate,
    begin, end,
    samples, kinds, regions, counts, fills, uncertainRanges,
    blocks: verifiedBlocks,
  };
}

/** 导出 WAV 时随附的出处清单：PCM 本身无法携带“补静音/真静音”标记。 */
export function rescueRangeManifest(range) {
  return {
    schema: 'dab-rescue-range-markers/1',
    rate: range.rate,
    beginFrame: range.begin,
    endFrame: range.end,
    frameCount: range.end - range.begin,
    frameKindLegend: {
      verified: '校验通过音块的解码样本；值为 0 时是录音自带的真静音',
      filled: '已确认坏块范围内按等长补入的静音，不是录音内容',
      uncertain: '长度损坏后无法证明原样帧位置的区间；WAV 中为零占位，不作为恢复音频',
    },
    counts: { ...range.counts },
    regions: range.regions.map((region) => ({
      beginFrame: region.start, endFrame: region.end, frames: region.end - region.start, kind: region.kind,
    })),
    filledRanges: range.fills.map((fill) => ({
      blockIndex: fill.index, beginFrame: fill.start, endFrame: fill.end, frames: fill.frames, reason: fill.reason,
    })),
    uncertainRanges: range.uncertainRanges.map((range) => ({
      beginFrame: range.start, endFrame: range.end, frames: range.frames,
      blockIndices: range.indices,
    })),
  };
}
