// 还原会话：在一份已打开的旧 DAB 上装入一件或多件 DAP1 附件。
// - DAB 本身始终可单独解码试听；
// - 附件先完整解析、校验和与内容指纹绑定、区间有效性检查，再做事务性合并；
// - 与已装附件（或同件内重叠区间）逐样核对，遇到第一个不同的重叠帧即
//   报告帧号并拒绝整件，新覆盖的帧也不生效；
// - 覆盖范围内用附件中的原始 16 位样值，范围外保持旧 DAB 解码值；
// - 取下某件后按其余附件重建覆盖，其他附件的样值继续保留；
// - restoreRange 的结果与 restoreAll 的同段切片逐样一致。

import { openBlocks } from './open-blocks.js';
import { decode } from './decode.js';
import { parseAttachment, toArrayBuffer } from './attach-format.js';
import { fnv1a64 } from './hash.js';
import { fromPcm } from './pcm-scale.js';
import { errorMetrics } from './quality.js';

export class AttachmentConflictError extends Error {
  constructor(frame, incoming, existing) {
    super(`第 ${frame} 帧在附件重叠处的样值不一致（新附件为 ${incoming}，已装版本为 ${existing}）。已拒绝整件附件，它新覆盖的帧也没有生效。`);
    this.name = 'AttachmentConflictError';
    this.frame = frame;
    this.incoming = incoming;
    this.existing = existing;
  }
}

function describeRecord(record) {
  return {
    uid: record.uid,
    id: record.id,
    size: record.size,
    intervals: record.intervals.map(({ begin, end, count }) => ({ begin, end, count })),
  };
}

export function openRestoration(dab) {
  const file = openBlocks(toArrayBuffer(dab));
  const dabFingerprint = fnv1a64(new Uint8Array(file.buffer));

  let patch = new Int16Array(file.frames);
  let covered = new Uint8Array(file.frames);
  const attachments = [];
  let sequence = 0;

  function rebuildOverlay() {
    const nextPatch = new Int16Array(file.frames);
    const nextCovered = new Uint8Array(file.frames);
    for (const record of attachments) {
      for (const interval of record.parsed.intervals) {
        for (let i = 0; i < interval.count; i++) {
          const frame = interval.begin + i;
          nextPatch[frame] = interval.samples[i];
          nextCovered[frame] = 1;
        }
      }
    }
    patch = nextPatch;
    covered = nextCovered;
  }

  function install(input) {
    const buffer = toArrayBuffer(input);
    const attachment = parseAttachment(buffer);
    const meta = attachment.meta;

    if (
      meta.rate !== file.rate ||
      meta.frames !== file.frames ||
      meta.blockFrames !== file.blockFrames ||
      meta.dabBytes !== file.buffer.byteLength ||
      meta.fingerprint !== dabFingerprint
    ) {
      throw new Error('附件与当前 DAB 的实际内容不对应（采样率、帧数、块长或内容指纹不一致）。即使规格相同也不能套到另一份录音上，已拒绝装入。');
    }

    for (const interval of attachment.intervals) {
      if (interval.begin < 0 || interval.end > file.frames || interval.begin >= interval.end) {
        throw new Error(`附件区间 [${interval.begin}, ${interval.end}) 无效或超出 ${file.frames} 帧范围，已拒绝整件附件。`);
      }
    }

    // 在副本上合并，保证任何失败都不改动当前可听版本。
    const nextPatch = patch.slice();
    const nextCovered = covered.slice();
    let firstConflict = null;
    let conflictIncoming = 0;
    let conflictExisting = 0;

    for (const interval of attachment.intervals) {
      for (let i = 0; i < interval.count; i++) {
        const frame = interval.begin + i;
        const value = interval.samples[i];
        if (nextCovered[frame] && nextPatch[frame] !== value) {
          if (firstConflict === null || frame < firstConflict) {
            firstConflict = frame;
            conflictIncoming = value;
            conflictExisting = nextPatch[frame];
          }
        } else {
          nextPatch[frame] = value;
          nextCovered[frame] = 1;
        }
      }
    }

    if (firstConflict !== null) {
      throw new AttachmentConflictError(firstConflict, conflictIncoming, conflictExisting);
    }

    patch = nextPatch;
    covered = nextCovered;
    const record = {
      uid: ++sequence,
      id: `附件 ${sequence}`,
      size: buffer.byteLength,
      parsed: attachment,
      intervals: attachment.intervals,
    };
    attachments.push(record);
    return describeRecord(record);
  }

  function remove(uid) {
    const index = attachments.findIndex((record) => record.uid === uid);
    if (index < 0) throw new Error('没有找到要取下的附件。');
    const [removed] = attachments.splice(index, 1);
    rebuildOverlay();
    return describeRecord(removed);
  }

  function list() {
    return attachments.map(describeRecord);
  }

  function coveredCount() {
    let count = 0;
    for (const flag of covered) count += flag;
    return count;
  }

  function restoreRange(begin = 0, end = file.frames) {
    if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end > file.frames || begin >= end) {
      throw new Error('还原区间须为音频内的非空样帧范围（帧号从 0 开始，含起点、不含终点）。');
    }
    const decoded = decode(file, begin, end);
    const samples = decoded.samples;
    let restoredFrames = 0;
    for (let offset = 0; offset < samples.length; offset++) {
      const frame = begin + offset;
      if (covered[frame]) {
        samples[offset] = fromPcm(patch[frame]);
        restoredFrames++;
      }
    }
    return { samples, blocks: decoded.blocks, restoredFrames };
  }

  function restoreAll() {
    return restoreRange(0, file.frames).samples;
  }

  return {
    file,
    install,
    remove,
    list,
    coveredCount,
    restoreRange,
    restoreAll,
    get attachmentCount() {
      return attachments.length;
    },
  };
}

// 与既有 audition 同形状，供界面复用波形、指标和导出；有附件时样值为还原结果。
export function auditionRestored(session, restoration, begin, end) {
  const recovered = restoration.restoreRange(begin, end);
  const original = session.source ? session.source.samples.subarray(begin, end) : null;
  return {
    samples: recovered.samples,
    blocks: recovered.blocks,
    original,
    restoredFrames: recovered.restoredFrames,
    quality: original ? errorMetrics(original, recovered.samples) : null,
  };
}
