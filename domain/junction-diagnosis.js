import { decode } from './decode.js';
import { seed } from './initial-seed.js';
import { chooseCode } from './quantizer.js';
import { advance } from './predictor.js';
import { readBlock } from './read-block.js';
import { getCode } from './nibble.js';
import { toPcm, fromPcm } from './pcm-scale.js';

// 接头咔声归因诊断：所有证据都落在从零计数的绝对样帧位置上，
// 阈值以 16 位 PCM 整数样值尺度计量。

export const DEFAULT_MIN_CHANGE = 500;
export const PCM_VALUE_MIN = -32768;
export const PCM_VALUE_MAX = 32767;
export const MAX_PCM_DELTA = 65535;

export function normalizeThreshold(value) {
  const threshold = Number(value);
  if (!Number.isFinite(threshold) || threshold < 1) {
    throw new Error('最小可报告变化量须为不小于 1 的 16 位 PCM 样值。');
  }
  return Math.floor(threshold);
}

// 归一化浮点原声 -> 16 位 PCM 整数样值（与 WAV / 预测器内部尺度一致）。
export function sourcePcm(samples) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) pcm[i] = toPcm(samples[i]);
  return pcm;
}

// 当前压缩结果的整段精确重构，直接取每个样帧的预测器整数状态，
// 与生产解码 decode() 写入 Float32 前的值完全一致。
export function decodedPcm(file) {
  const pcm = new Int16Array(file.frames);
  for (const record of file.index) {
    const state = readBlock(file.buffer, record);
    for (let frame = 0; frame < record.count; frame++) {
      const value = frame === 0
        ? state.value
        : advance(state, getCode(state.payload, frame - 1));
      pcm[record.start + frame] = value;
    }
  }
  return pcm;
}

// 同源对照：同一原声、同一套种子/步长估计与四位自适应差分，
// 但只有一个连续预测器跑完整段，不在任何音块接头重新起步。
// 它是内存中的反事实对照，不写入、不重新编码原压缩成品。
export function continuousControlPcm(sourceSamples) {
  const pcm = new Int16Array(sourceSamples.length);
  const state = seed(sourceSamples);
  pcm[0] = state.value;
  for (let i = 1; i < sourceSamples.length; i++) {
    const code = chooseCode(toPcm(sourceSamples[i]), state.value, state.step);
    advance(state, code);
    pcm[i] = state.value;
  }
  return pcm;
}

// 一对相邻样帧附近的共同试听上下文；只夹取到真实长度，绝不补填充。
export function pairContext(pairIndex, frames, radius = 64) {
  const i = Math.max(0, Math.min(frames - 2, pairIndex));
  return {
    begin: Math.max(0, i - radius),
    end: Math.min(frames, i + 2 + radius),
  };
}

function trackPair(pcm, i) {
  return { left: pcm[i], right: pcm[i + 1], delta: Math.abs(pcm[i + 1] - pcm[i]) };
}

// 组装一次会话的三轨同源分析（与阈值无关，阈值拖动时无需重算对照）。
export function analyzeSession(session) {
  const file = session?.file;
  const source = session?.source ?? null;
  if (!file) throw new Error('诊断需要当前压缩结果。');

  const compPcm = decodedPcm(file);
  const compFloat = Float32Array.from(compPcm, fromPcm);

  if (!source) {
    return {
      available: false,
      reason: 'missing-original',
      frames: file.frames,
      rate: file.rate,
      blockFrames: file.blockFrames,
      comp: { pcm: compPcm, float: compFloat },
      boundaryStarts: boundaryMap(file),
      boundaryPairs: boundaryPairIndices(file, file.frames),
    };
  }

  const frames = Math.min(file.frames, source.samples.length);
  if (file.rate !== source.rate) throw new Error('原声与压缩结果的采样率不一致。');

  const originalPcm = sourcePcm(source.samples);
  const controlPcm = continuousControlPcm(source.samples);
  const controlFloat = Float32Array.from(controlPcm, fromPcm);

  return {
    available: true,
    reason: null,
    frames,
    rate: file.rate,
    blockFrames: file.blockFrames,
    comp: { pcm: compPcm, float: compFloat },
    original: { pcm: originalPcm, float: source.samples },
    control: { pcm: controlPcm, float: controlFloat },
    boundaryStarts: boundaryMap(file),
    boundaryPairs: boundaryPairIndices(file, frames),
  };
}

function boundaryMap(file) {
  const map = new Map();
  file.index.forEach((record, blockIndex) => {
    if (record.start > 0) map.set(record.start, { blockIndex, start: record.start });
  });
  return map;
}

function boundaryPairIndices(file, frames) {
  return file.index
    .filter(record => record.start > 0 && record.start < frames)
    .map(record => record.start - 1)
    .sort((a, b) => a - b);
}

// 评估某一对相邻样帧的三轨证据与判定。证据只取决于绝对帧号与数据，
// 与选区无关，因此换选区后共同保留的对得到完全相同的记录。
export function evaluatePair(analysis, i, threshold) {
  const t = normalizeThreshold(threshold);
  const j = i + 1;
  const compressed = trackPair(analysis.comp.pcm, i);
  const original = trackPair(analysis.original.pcm, i);
  const control = trackPair(analysis.control.pcm, i);
  const boundaryInfo = analysis.boundaryStarts.get(j) ?? null;
  const boundary = boundaryInfo !== null;

  let verdict;
  if (compressed.delta < t) verdict = 'quiet';
  else if (original.delta >= t) verdict = 'source-change';
  else if (boundary) verdict = 'restart-click';
  else verdict = 'intra-block-jump';

  return {
    i,
    j,
    pairLabel: `第 ${i} → ${j} 帧`,
    boundary,
    blockIndex: boundaryInfo ? boundaryInfo.blockIndex : null,
    boundaryStart: boundaryInfo ? boundaryInfo.start : null,
    compressed,
    original,
    control,
    threshold: t,
    verdict,
    attributed: verdict === 'restart-click',
    controlWeakened: control.delta < compressed.delta,
    controlBelowThreshold: control.delta < t,
  };
}

// 应用操作者设定的最小可报告变化量，产出块界清单与全部可报告跳变。
export function scanDiagnosis(analysis, threshold = DEFAULT_MIN_CHANGE) {
  if (!analysis.available) return analysis;
  const t = normalizeThreshold(threshold);
  const junctions = analysis.boundaryPairs.map(i => evaluatePair(analysis, i, t));
  const reportable = [];
  for (let i = 0; i < analysis.frames - 1; i++) {
    const evidence = evaluatePair(analysis, i, t);
    if (evidence.compressed.delta >= t) reportable.push(evidence);
  }
  const counts = {
    boundaries: junctions.length,
    restartClick: junctions.filter(e => e.verdict === 'restart-click').length,
    sourceChange: reportable.filter(e => e.verdict === 'source-change').length,
    intraBlockJump: reportable.filter(e => e.verdict === 'intra-block-jump').length,
    quietBoundary: junctions.filter(e => e.verdict === 'quiet').length,
    reportablePairs: reportable.length,
  };
  return { ...analysis, threshold: t, junctions, reportable, counts };
}

// 便捷入口：会话形如 session.js 的 { file, source }。
export function buildDiagnosis(session, threshold = DEFAULT_MIN_CHANGE) {
  const analysis = analyzeSession(session);
  if (!analysis.available) return analysis;
  return scanDiagnosis(analysis, threshold);
}

// 把绝对帧证据按选区 [begin,end)（end 不含）过滤。
// 一对相邻样帧必须两个端点都在选区内才保留；单帧选区返回证据不足。
export function scopeSelection(report, begin, end) {
  if (!Number.isInteger(begin) || !Number.isInteger(end) || begin < 0 || end > report.frames || begin >= end) {
    throw new Error('选区须为素材时间轴内的非空样帧范围。');
  }
  const frameCount = end - begin;
  const pairCount = frameCount - 1;
  const fullyInside = evidence => evidence.i >= begin && evidence.j < end;
  const junctionRows = (report.junctions ?? []).filter(fullyInside);
  const otherRows = (report.reportable ?? []).filter(e => fullyInside(e) && !e.boundary);
  const byPair = new Map();
  for (const evidence of junctionRows) byPair.set(evidence.i, evidence);
  for (const evidence of otherRows) byPair.set(evidence.i, evidence);
  const rows = [...byPair.values()].sort((a, b) => a.i - b.i);
  return {
    begin,
    end,
    frameCount,
    pairCount,
    status: pairCount < 1 ? 'insufficient' : 'ok',
    rows,
    junctionRows,
    otherRows,
    boundaryRows: junctionRows,
    attributed: junctionRows.filter(e => e.attributed),
    sourceChanges: junctionRows.filter(e => e.verdict === 'source-change'),
    quietBoundaries: junctionRows.filter(e => e.verdict === 'quiet'),
  };
}

// 供没有原声时的压缩试听使用：与 session.audition 同样的整段解码。
export function compressedTrack(session) {
  const decoded = decode(session.file, 0, session.file.frames);
  return decoded.samples;
}
