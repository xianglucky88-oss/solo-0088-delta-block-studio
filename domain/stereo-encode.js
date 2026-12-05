import { validMeta, writeHeader, headerBytes } from './file-header.js';
import { indexStereoSegments } from './stereo-layout.js';
import { blockBytes } from './block-layout.js';
import { encodeIntegerBlock } from './encode-block.js';
import { decodeIntegerBlock } from './decode-block.js';
import { stereoTracks } from './stereo-source.js';
import { toPcm } from './pcm-scale.js';
import {
  REP_LR,
  REP_MS,
  REP_AUTO,
  normalizeRepresentation,
  representationTag,
} from './representation.js';
import { encodeComponents, decodeComponents } from './mid-side.js';

// 把规范化浮点左右轨（与 monoSource/demoSource 相同的 [-1,1] 约定）
// 转成整数 PCM 轨。极端反相值 1/-1 分别落在 32767/-32768，
// 后续中侧变换在宽整数域完成，不会因中间和差超 Int16 而裁剪。
export function toIntegerStereo(source) {
  const [leftFloat, rightFloat] = stereoTracks(source);
  if (leftFloat.length !== rightFloat.length) throw new Error('左右声道样帧数不一致。');
  const left = Int32Array.from(leftFloat, toPcm);
  const right = Int32Array.from(rightFloat, toPcm);
  return { rate: source.rate, left, right, frames: left.length };
}

// 试用某种表示编码并解码一个段，统计回到左右声道后的整数平方误差。
// 选择基于真实差分码流的重构结果，而不是只看波形相关性，因此与
// 现有自适应四位差分、预测种子和量化步长完全一致。
export function segmentChannelSse(mode, left, right) {
  const count = left.length;
  const bytesEach = blockBytes(count);
  const components = encodeComponents(left, right, mode);
  const bufferA = new ArrayBuffer(bytesEach);
  const bufferB = new ArrayBuffer(bytesEach);
  encodeIntegerBlock(components.a, new Uint8Array(bufferA));
  encodeIntegerBlock(components.b, new Uint8Array(bufferB));
  const recordA = { offset: 0, bytes: bytesEach, count };
  const recordB = { offset: 0, bytes: bytesEach, count };
  const decodedA = decodeIntegerBlock(bufferA, recordA);
  const decodedB = decodeIntegerBlock(bufferB, recordB);
  const restored = decodeComponents(decodedA, decodedB, mode);
  let sse = 0;
  for (let i = 0; i < count; i++) {
    const dl = left[i] - restored.left[i];
    const dr = right[i] - restored.right[i];
    sse += dl * dl + dr * dr;
  }
  return sse;
}

// 自动按段选择：左右几乎相同或明显反相时中侧通常把能量集中到一个
// 组件；互不相关时左右表示更直接。同失真时优先中侧以利用相关性。
export function chooseSegmentMode(left, right) {
  const sseLr = segmentChannelSse(REP_LR, left, right);
  const sseMs = segmentChannelSse(REP_MS, left, right);
  return sseMs <= sseLr ? REP_MS : REP_LR;
}

function segmentSlice(track, record) {
  return track.subarray(record.start, record.start + record.count);
}

// 解析每段表示计划。支持：
//   { mode: 'auto'|'lr'|'ms' }                 全部段统一
//   { representation: 'ms' }                   别名
//   { plan: ['ms','lr', ...] }                 按段索引
//   { plan: (record, ctx) => 'ms' }            回调
//   { choose: (record, ctx) => 'lr' }          回调别名
export function resolveSegmentModes(index, left, right, options = {}) {
  const explicit = options.plan ?? options.modes ?? options.segmentModes;
  const fixed = options.mode ?? options.representation ?? options.encoding ?? options.defaultMode;
  const chooser = typeof options.choose === 'function'
    ? options.choose
    : typeof explicit === 'function' ? explicit
      : typeof fixed === 'function' ? fixed : null;

  if (chooser) {
    return index.map((record, index) => normalizeRepresentation(chooser(record, {
      index,
      left: segmentSlice(left, record),
      right: segmentSlice(right, record),
    })));
  }
  if (Array.isArray(explicit)) {
    return index.map((record, i) => {
      const wanted = normalizeRepresentation(explicit[i]);
      if (wanted !== REP_AUTO) return wanted;
      return chooseSegmentMode(segmentSlice(left, record), segmentSlice(right, record));
    });
  }
  if (typeof fixed === 'string') {
    const mode = normalizeRepresentation(fixed);
    if (mode !== REP_AUTO) return index.map(() => mode);
  }
  return index.map(record => chooseSegmentMode(segmentSlice(left, record), segmentSlice(right, record)));
}

// 编码双声道素材为 DAB2 容器。返回 ArrayBuffer，与单声道 encode 一致；
// 段表示写入每个段的标记字节，配对块按标记各自编码。
export function encodeStereo(source, blockFrames, options = {}) {
  const { rate, left, right, frames } = toIntegerStereo(source);
  validMeta(rate, frames, blockFrames);
  const { index, size } = indexStereoSegments(frames, blockFrames, headerBytes);
  const modes = resolveSegmentModes(index, left, right, options);

  const buffer = new ArrayBuffer(size);
  writeHeader(buffer, rate, frames, blockFrames, 2);

  index.forEach((record, i) => {
    const mode = modes[i];
    if (mode !== REP_LR && mode !== REP_MS) throw new Error(`第 ${i} 段缺少有效的声道表示。`);
    const tag = representationTag(mode);
    const tagView = new Uint8Array(buffer, record.tagOffset, 2);
    tagView[0] = tag;
    tagView[1] = 0;

    const segmentLeft = segmentSlice(left, record);
    const segmentRight = segmentSlice(right, record);
    const components = encodeComponents(segmentLeft, segmentRight, mode);
    encodeIntegerBlock(components.a, new Uint8Array(buffer, record.a.offset, record.a.bytes));
    encodeIntegerBlock(components.b, new Uint8Array(buffer, record.b.offset, record.b.bytes));

    record.mode = mode;
    record.tag = tag;
  });

  return buffer;
}

// 语义化别名。
export const encodeDab2 = encodeStereo;
export const encodeStereoContainer = encodeStereo;
