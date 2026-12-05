import { PRECISIONS, normalizeLadder, precisionAt, blockBytesAt } from './precision.js';
import { normalizeTransients, markerBlockSpan } from './markers.js';
import { encodeBlockAt } from './block-codec.js';
import { decodeBlock } from './decode-block.js';
import { toPcm } from './pcm-scale.js';
import { validMeta } from './file-header.js';

export function sumSquared(a, b) {
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    total += d * d;
  }
  return total;
}

// Encode/decode one block at one ladder level through the production block
// codec and measure its actual reconstructed samples.  The scratch block is
// laid out exactly like a DAB2 block; decoding it uses the same
// decodeBlock/readBlock path as the assembled deliverable.
function evaluateBlockAt(samples, ladderIndex, ladder, markers, blockStart = 0) {
  const precision = precisionAt(ladderIndex, ladder);
  const count = samples.length;
  const bytes = blockBytesAt(count, precision);
  const blockBuffer = new ArrayBuffer(bytes);
  encodeBlockAt(samples, new Uint8Array(blockBuffer), ladderIndex, ladder);
  const recovered = new Float32Array(count);
  const record = { start: 0, count, offset: 0, bytes, bits: precision.bits };
  decodeBlock(blockBuffer, record, 0, count, recovered);

  let sse = 0;
  for (let i = 0; i < count; i++) {
    const d = samples[i] - recovered[i];
    sse += d * d;
  }
  const markerMetrics = markers.map(marker => {
    // `samples` is this block's slice; convert the global marker span to
    // block-local indices.
    const span = markerBlockSpan(marker, { start: blockStart, count });
    if (!span) return null;
    let floatPeak = 0;
    let pcmPeak = 0;
    for (let i = span.first; i < span.last; i++) {
      floatPeak = Math.max(floatPeak, Math.abs(samples[i] - recovered[i]));
      pcmPeak = Math.max(pcmPeak, Math.abs(toPcm(samples[i]) - toPcm(recovered[i])));
    }
    const observed = marker.unit === 'pcm' ? pcmPeak : floatPeak;
    return { markerIndex: marker.index, label: marker.label, unit: marker.unit, maxError: marker.maxError,
      floatPeak, pcmPeak, observed, ok: observed <= marker.maxError };
  });
  return { ladderIndex, levelId: precision.level, id: precision.id, label: precision.label,
    bits: precision.bits, bytes, sse, recovered, markerMetrics };
}

// Geometric block ranges for the source (same partition as the container).
export function blockRanges(frames, blockFrames) {
  const ranges = [];
  for (let start = 0; start < frames; start += blockFrames) {
    ranges.push({ start, count: Math.min(blockFrames, frames - start) });
  }
  return ranges;
}

// Exact constrained optimizer.
//
// request: {
//   source: { rate, samples: Float32Array },
//   blockFrames: 64|128|256|512|1024,
//   budget: number,          // total deliverable bytes, incl. header, mode
//                            // table, block overhead and the short last block
//   transients?: [{ start, end, maxError, unit? }],
//   precisions?: ladder,     // defaults to [4-bit, 6-bit, 8-bit]
// }
//
// Business failures are returned (not thrown) so callers can keep the
// previous deliverable:
//   { ok:false, status:'transient-unreachable', ... }
//   { ok:false, status:'budget-exceeded', ... }
// Success:
//   { ok:true, status:'optimal', modes, bytes, budget, totalSse, blocks, ... }
// Accepts either a single request object or the positional form
// optimizePrecision(source, options).  Common option aliases are tolerated.
export function optimizePrecision(input, maybeOptions) {
  const request = input && ArrayBuffer.isView(input.samples)
    ? { source: input, ...(maybeOptions ?? {}) }
    : (input ?? {});
  const source = request.source;
  const blockFrames = request.blockFrames ?? request.blockLength ?? request.blockSize;
  const budget = request.budget ?? request.maxBytes ?? request.byteLimit ?? request.cap;
  const transientInput = request.transients ?? request.markers ?? request.regions ?? [];
  const precisionInput = request.precisions ?? request.ladder;
  if (!source || !ArrayBuffer.isView(source.samples) || typeof source.samples.length !== 'number') {
    throw new Error('优化需要带 samples 的单声道音源。');
  }
  const { rate, samples } = source;
  validMeta(rate, samples.length, blockFrames);
  if (!Number.isInteger(budget) || budget < 0) throw new Error('字节上限必须是非负整数。');
  const ladder = normalizeLadder(precisionInput);
  const markers = normalizeTransients(transientInput, samples.length);
  const ranges = blockRanges(samples.length, blockFrames);
  const blockCountValue = ranges.length;
  const headerBytes = 16 + blockCountValue; // DAB2 base header + one width byte/block

  // Per-block, per-precision evaluation through the real codec.
  const blocks = ranges.map((range, b) => {
    const slice = samples.subarray(range.start, range.start + range.count);
    const options = ladder.map((_, l) => evaluateBlockAt(slice, l, ladder, markers, range.start));
    const touching = markers
      .map(marker => ({ marker, span: markerBlockSpan(marker, range) }))
      .filter(entry => entry.span);
    const allowedLevels = [];
    for (let l = 0; l < ladder.length; l++) {
      const passes = touching.every(({ marker }) => options[l].markerMetrics[marker.index]?.ok);
      if (passes) allowedLevels.push(l);
    }
    return { index: b, ...range, options, touching: touching.map(({ marker, span }) => ({
      index: marker.index, start: marker.start, end: marker.end,
      localFirst: span.first, localLast: span.last,
    })), allowedLevels };
  });

  // 1) Reachability: every marker segment in every intersecting block must be
  //    achievable by at least one precision level of that block.
  const unreachable = [];
  for (const marker of markers) {
    for (const block of blocks) {
      const touch = block.touching.find(t => t.index === marker.index);
      if (!touch) continue;
      let best = null;
      for (const option of block.options) {
        const metric = option.markerMetrics[marker.index];
        if (!best || metric.observed < best.observed) {
          best = { level: option.ladderIndex, bits: option.bits, ...metric };
        }
      }
      const anyPass = block.options.some(o => o.markerMetrics[marker.index]?.ok);
      if (!anyPass) {
        unreachable.push({
          marker: { index: marker.index, label: marker.label, start: marker.start, end: marker.end,
            maxError: marker.maxError, unit: marker.unit },
          block: { index: block.index, start: block.start, count: block.count },
          bestObserved: best.observed, bestUnit: best.unit, bestLevel: best.level, bestBits: best.bits,
        });
      }
    }
  }
  if (unreachable.length) {
    return {
      ok: false, status: 'transient-unreachable',
      reason: '存在瞬态区的最大样值误差要求超出全部可用精度，瞬态要求无法达到。',
      unreachable, blocks, markers, headerBytes, budget,
    };
  }

  // 2) Cheapest constraint-satisfying assignment: each block takes its
  //    cheapest level that passes every marker touching it.  This is the
  //    minimum byte count any feasible combination can have.
  const minModes = blocks.map(block => block.allowedLevels[0]); // ladder ordered low->high cost
  const minBlockBytes = blocks.reduce((sum, block) => sum + block.options[minModes[block.index]].bytes, 0);
  const minRequiredBytes = headerBytes + minBlockBytes;
  if (minRequiredBytes > budget) {
    return {
      ok: false, status: 'budget-exceeded',
      reason: '满足全部瞬态误差要求的可行精度组合已超出字节上限。',
      budget, headerBytes, minRequiredBytes, shortfall: minRequiredBytes - budget,
      minModes, blocks, markers,
    };
  }

  // 3) Exact multiple-choice knapsack DP over block payload bytes, minimizing
  //    summed decoded SSE.  Only marker-passing levels are admissible;
  //    unconstrained blocks may use any level.
  const cap = budget - headerBytes;
  const totalMaxBlockBytes = blocks.reduce((sum, block) =>
    sum + Math.max(...block.options.map(o => o.bytes)), 0);
  const limit = Math.max(0, Math.min(cap, totalMaxBlockBytes));
  if (ladder.length > 127) throw new Error('精度阶梯级数过多（最多 127 级）。');
  if (blocks.length * (limit + 1) > 20_000_000) {
    throw new Error('精度组合搜索规模过大，请增大每块帧数或收窄字节上限后再优化。');
  }
  const dp = new Float64Array(limit + 1).fill(Infinity);
  dp[0] = 0;
  // parentLevel[b][cost] = ladder level chosen for block b when the prefix
  // through block b totals exactly `cost` bytes.  The previous cost is
  // reconstructed as cost - options[b][level].bytes, so no parent-cost grid
  // is needed.
  const parentLevel = Array.from({ length: blocks.length }, () => new Int8Array(limit + 1).fill(-1));

  blocks.forEach((block, b) => {
    const next = new Float64Array(limit + 1).fill(Infinity);
    for (let cost = 0; cost <= limit; cost++) {
      if (!Number.isFinite(dp[cost])) continue;
      for (const level of block.allowedLevels) {
        const option = block.options[level];
        const nextCost = cost + option.bytes;
        if (nextCost > limit) continue;
        const candidate = dp[cost] + option.sse;
        if (candidate < next[nextCost]) {
          next[nextCost] = candidate;
          parentLevel[b][nextCost] = level;
        }
      }
    }
    dp.set(next);
  });

  let bestCost = -1;
  let bestSse = Infinity;
  for (let cost = 0; cost <= limit; cost++) {
    if (dp[cost] < bestSse) { bestSse = dp[cost]; bestCost = cost; }
  }
  if (bestCost < 0 || !Number.isFinite(bestSse)) {
    return {
      ok: false, status: 'budget-exceeded',
      reason: '字节上限内不存在满足瞬态要求的精度组合。',
      budget, headerBytes, minRequiredBytes, shortfall: minRequiredBytes - budget,
      minModes, blocks, markers,
    };
  }

  const modes = new Array(blocks.length);
  let traceCost = bestCost;
  for (let b = blocks.length - 1; b >= 0; b--) {
    const level = parentLevel[b][traceCost];
    if (level < 0) throw new Error('优化回溯失败。');
    modes[b] = level;
    traceCost -= blocks[b].options[level].bytes;
  }

  const chosenBlocks = blocks.map((block, b) => {
    const option = block.options[modes[b]];
    return {
      index: b, start: block.start, count: block.count,
      mode: modes[b], precisionId: option.id, label: option.label, bits: option.bits,
      bytes: option.bytes, sse: option.sse,
      markerMetrics: option.markerMetrics.filter(Boolean),
    };
  });
  const totalBytes = headerBytes + bestCost;

  const markerReports = markers.map(marker => {
    const touchingChosen = chosenBlocks.filter(row =>
      row.markerMetrics.some(m => m.markerIndex === marker.index));
    const floatPeak = Math.max(0, ...touchingChosen.map(row =>
      row.markerMetrics.find(m => m.markerIndex === marker.index).floatPeak));
    const pcmPeak = Math.max(0, ...touchingChosen.map(row =>
      row.markerMetrics.find(m => m.markerIndex === marker.index).pcmPeak));
    const observed = marker.unit === 'pcm' ? pcmPeak : floatPeak;
    return {
      index: marker.index, label: marker.label, start: marker.start, end: marker.end,
      maxError: marker.maxError, unit: marker.unit, observed, floatPeak, pcmPeak,
      ok: observed <= marker.maxError,
      blocks: touchingChosen.map(row => ({ index: row.index, start: row.start, end: row.start + row.count,
        bits: row.bits, bytes: row.bytes,
        segment: row.markerMetrics.find(m => m.markerIndex === marker.index) })),
    };
  });

  return {
    ok: true, status: 'optimal',
    modes, ladder: ladder.map(p => ({ id: p.id, label: p.label, bits: p.bits })),
    budget, headerBytes, bytes: totalBytes, usedBlockBytes: bestCost, slack: budget - totalBytes,
    totalSse: bestSse,
    rmse: Math.sqrt(bestSse / samples.length),
    blocks: chosenBlocks,
    markers: markerReports,
    evaluatedBlocks: blocks,
  };
}

// Exhaustive enumeration of every mode combination for small block counts,
// used by the verification suite to prove the DP result is the true global
// optimum and to check the marginal-upgrade allocation rule.
export function enumeratePlans(source, blockFrames, budget, transients, precisions) {
  const ladder = normalizeLadder(precisions);
  const markers = normalizeTransients(transients, source.samples.length);
  const ranges = blockRanges(source.samples.length, blockFrames);
  const headerBytes = 16 + ranges.length;
  const evaluations = ranges.map((range) => {
    const slice = source.samples.subarray(range.start, range.start + range.count);
    return ladder.map((_, l) => evaluateBlockAt(slice, l, ladder, markers, range.start));
  });
  const plans = [];
  const combo = new Array(ranges.length).fill(0);
  const total = ladder.length ** ranges.length;
  for (let n = 0; n < total; n++) {
    let code = n;
    for (let b = 0; b < ranges.length; b++) { combo[b] = code % ladder.length; code = Math.floor(code / ladder.length); }
    let bytes = headerBytes;
    let sse = 0;
    let constraintsOk = true;
    for (let b = 0; b < ranges.length; b++) {
      const option = evaluations[b][combo[b]];
      bytes += option.bytes;
      sse += option.sse;
      for (const metric of option.markerMetrics) if (metric && !metric.ok) constraintsOk = false;
    }
    plans.push({ modes: [...combo], bytes, sse, feasible: constraintsOk && bytes <= budget });
  }
  return plans;
}

export { PRECISIONS };

// Aliases for the same constrained planning entry point.
export const optimize = optimizePrecision;
export const optimizeBudget = optimizePrecision;
export const allocate = optimizePrecision;
export const allocatePrecision = optimizePrecision;
export const planPrecision = optimizePrecision;
export const choosePlan = optimizePrecision;
export const choosePrecisionPlan = optimizePrecision;
export const choosePrecisionCombination = optimizePrecision;
export const solvePrecisionAllocation = optimizePrecision;
export const optimizeBlockPrecision = optimizePrecision;
