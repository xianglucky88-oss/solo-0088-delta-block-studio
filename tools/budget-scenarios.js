import assert from 'node:assert/strict';
import { optimizePrecision, enumeratePlans } from '../domain/optimizer.js';
import { optimizeDelivery, createDeliveryKeeper } from '../domain/delivery.js';
import { PRECISIONS, PRECISIONS_DUAL } from '../domain/precision.js';
import { encode } from '../domain/encode.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { demoSource } from '../domain/demo-source.js';

// ---------------------------------------------------------------------------
// Fixture 1: long stationary bed with a SHORT LAST BLOCK (40 frames after six
// full 128-frame blocks).  Three transients have very different upgrade gains;
// the cheap last-block upgrade must NOT win when only one upgrade fits.
export function marginalFixture() {
  const blockFrames = 128;
  const fullBlocks = 6;
  const lastCount = 40;
  const frames = fullBlocks * blockFrames + lastCount; // 808, 7 blocks
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    samples[i] = 0.015 * Math.sin(2 * Math.PI * 330 * i / 16000)
      + 0.004 * Math.sin(2 * Math.PI * 880 * i / 16000);
  }
  const spike = (blockStart, offsets, amps) => offsets.forEach((off, k) => {
    samples[blockStart + off] = amps[k];
  });
  spike(2 * blockFrames, [60, 61, 62], [0.95, -0.8, 0.55]); // block 2: largest gain
  spike(4 * blockFrames, [20, 21], [0.35, -0.3]);           // block 4: smaller gain
  spike(6 * blockFrames, [5, 6], [0.12, -0.1]);              // last (short) block: tiny gain
  return { source: { rate: 16000, samples }, blockFrames, frames, blockCount: 7, lastCount };
}

export function checkMarginalShortLast() {
  const { source, blockFrames, lastCount } = marginalFixture();
  const plansAll = enumeratePlans(source, blockFrames, Number.MAX_SAFE_INTEGER, [], PRECISIONS_DUAL);
  const allLevel0 = plansAll.find(p => p.modes.every(m => m === 0));
  const singleUpgrades = plansAll
    .filter(p => p.modes.filter(m => m === 1).length === 1)
    .map(p => {
      const block = p.modes.indexOf(1);
      return { block, bytes: p.bytes, upgradeCost: p.bytes - allLevel0.bytes,
        sse: p.sse, gain: allLevel0.sse - p.sse };
    })
    .sort((a, b) => b.gain - a.gain);
  const winner = singleUpgrades[0];
  assert.equal(winner.block, 2, '最大误差收益应来自含强瞬态的第 2 块');
  const lastUpgrade = singleUpgrades.find(u => u.block === 6);
  assert.ok(lastUpgrade.upgradeCost < winner.upgradeCost, '末块升级更便宜（短块字节少）');
  assert.ok(winner.gain > 10 * lastUpgrade.gain, '强瞬态块的 SSE 收益远大于短末块');

  // Leftover bytes exactly fund this one upgrade (any second upgrade costs
  // more than the remaining slack).
  const budget = allLevel0.bytes + winner.upgradeCost;
  const result = optimizePrecision({ source, blockFrames, budget, precisions: PRECISIONS_DUAL });
  assert.equal(result.ok, true);
  assert.deepEqual(result.modes, [0, 0, 1, 0, 0, 0, 0], '唯一一次精度提升必须给收益最大的块');
  assert.equal(result.bytes, budget);
  assert.equal(result.modes[6], 0, '便宜的短末块不应挤占这次升级');

  // Cross-check against exhaustive enumeration under the same cap.
  const exhaustive = enumeratePlans(source, blockFrames, budget, [], PRECISIONS_DUAL)
    .filter(p => p.feasible)
    .sort((a, b) => a.sse - b.sse)[0];
  assert.deepEqual(result.modes, exhaustive.modes);
  assert.ok(Math.abs(result.totalSse - exhaustive.sse) < 1e-12);

  const delivery = optimizeDelivery({ source, blockFrames, budget, precisions: PRECISIONS_DUAL });
  assert.equal(delivery.ok, true, delivery.reason);
  assert.equal(delivery.buffer.byteLength, budget, '成品总字节必须等于实际上限用量');
  assert.ok(Math.abs(delivery.measuredSse - result.totalSse) < 1e-10);
  const file = openBlocks(delivery.buffer);
  assert.equal(file.format, 2);
  assert.deepEqual(file.precisionWidths, [4, 4, 8, 4, 4, 4, 4]);
  const full = decode(file);
  const windows = [[0, 1], [120, 140], [251, 273], [256, 257], [640, 700], [768, 808], [805, 808]];
  for (const [begin, end] of windows) {
    const fragment = decode(file, begin, end);
    assert.deepEqual(Array.from(fragment.samples), Array.from(full.samples.slice(begin, end)),
      `窗口 [${begin},${end}) 必须等于全文件解码切片`);
  }
  return {
    fixture: '末块不满的边际分配', frames: source.samples.length, blockFrames, lastCount,
    baselineBytes: allLevel0.bytes, budget, slack: result.slack,
    upgrade: { block: winner.block, cost: winner.upgradeCost, sseGain: winner.gain },
    lastBlockUpgrade: { block: 6, cost: lastUpgrade.upgradeCost, sseGain: lastUpgrade.gain },
    chosenModes: result.modes, totalSse: result.totalSse, rmse: result.rmse,
    windowChecks: windows.length,
  };
}

// ---------------------------------------------------------------------------
// Fixture 2: the built-in attack spans several 256-frame blocks (boundaries at
// 13056 and 13312).  A 0.012 float max-error marker forces block 51 to 8-bit
// and blocks 50/52 to 6-bit at the minimum feasible budget; every sample on
// both sides of every crossed boundary must pass in the assembled file.
export function checkBoundaryTransients() {
  const source = demoSource();
  const blockFrames = 256;
  const transients = [
    { start: 12900, end: 13360, maxError: 0.012, label: '攻击瞬态（跨块界）' },
  ];
  const required = optimizePrecision({ source, blockFrames, budget: 1, transients });
  assert.equal(required.status, 'budget-exceeded');
  const budget = required.minRequiredBytes;
  const delivery = optimizeDelivery({ source, blockFrames, budget, transients });
  assert.equal(delivery.ok, true, delivery.reason);
  assert.equal(delivery.bytes, budget);
  // No slack at the minimum feasible budget -> cheapest passing level per block.
  assert.equal(delivery.modes[50], 1, '块 50 至少需要 6 位');
  assert.equal(delivery.modes[51], 2, '块 51 只有 8 位能满足 0.012');
  assert.equal(delivery.modes[52], 1, '块 52 至少需要 6 位');
  for (let b = 0; b < delivery.modes.length; b++) {
    if (![50, 51, 52].includes(b)) assert.equal(delivery.modes[b], 0, '其余平稳块保持四位');
  }
  assert.ok(delivery.markerChecks.every(m => m.ok));
  const full = decode(delivery.file);
  const marker = transients[0];
  for (let i = marker.start; i < marker.end; i++) {
    const error = Math.abs(source.samples[i] - full.samples[i]);
    assert.ok(error <= marker.maxError + 1e-12, `瞬态帧 ${i} 误差 ${error} 超限`);
  }
  // Windows that start/end across the same block boundaries must match full.
  for (const [begin, end, expectedBlocks] of [[13040, 13080, 2], [13300, 13330, 2], [13100, 13101, 1], [12900, 13360, 3]]) {
    const fragment = decode(delivery.file, begin, end);
    assert.equal(fragment.blocks, expectedBlocks, `窗口 [${begin},${end}) 读取块数`);
    assert.deepEqual(Array.from(fragment.samples), Array.from(full.samples.slice(begin, end)));
  }
  return {
    fixture: '瞬态跨块界两侧达标', marker: { start: marker.start, end: marker.end, maxError: marker.maxError },
    budget, bytes: delivery.bytes,
    modes: { 50: delivery.modes[50], 51: delivery.modes[51], 52: delivery.modes[52] },
    markerPeak: delivery.markerChecks[0].floatPeak,
    markerBlocks: delivery.markerChecks[0].hits.map(h => ({ blockStart: h.block, bits: h.bits, begin: h.begin, end: h.end })),
    totalSse: delivery.measuredSse,
  };
}

// ---------------------------------------------------------------------------
// Fixture 3: an impossibly tight tolerance on a harsh isolated impulse is a
// transient requirement that no available precision can reach.
export function checkUnreachableClassification() {
  const blockFrames = 64;
  const frames = 400;
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) samples[i] = 0.01 * Math.sin(2 * Math.PI * 220 * i / 16000);
  samples[200] = 0.95;
  samples[201] = -0.9;
  samples[202] = 0.6;
  const source = { rate: 16000, samples };
  const previous = encode(source, blockFrames); // previous valid fixed-precision DAB1
  const transients = [{ start: 198, end: 205, maxError: 1e-6, label: '不可能的精度' }];
  const result = optimizeDelivery({ source, blockFrames, budget: 10 ** 9, transients, previous });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'transient-unreachable');
  assert.match(result.reason, /瞬态要求无法达到/);
  assert.ok(result.unreachable.length >= 1);
  assert.equal(result.previous, previous, '失败时原样保留上一份交付件缓冲区');
  const keeper = createDeliveryKeeper(previous);
  const kept = keeper.submit({ source, blockFrames, budget: 10 ** 9, transients });
  assert.equal(kept.status, 'transient-unreachable');
  assert.equal(keeper.current, previous, 'keeper 仍持有上一份有效交付件');
  const reopened = openBlocks(keeper.current);
  assert.equal(reopened.format, 1);
  assert.equal(decode(reopened).samples.length, frames);
  return {
    fixture: '瞬态要求不可达', status: result.status,
    unreachable: result.unreachable.map(u => ({ block: u.block.index, start: u.block.start,
      bestObserved: u.bestObserved, bestBits: u.bestBits })),
    previousBytes: result.previousBytes, keptReadable: true,
  };
}

// ---------------------------------------------------------------------------
// Fixture 4: the transient requirements ARE reachable, but even the cheapest
// constraint-satisfying combination exceeds the byte cap -> budget-exceeded,
// and the previous deliverable stays in place and readable.
export function checkBudgetExceededClassification() {
  const source = demoSource();
  const blockFrames = 256;
  const transients = [{ start: 12900, end: 13360, maxError: 0.012, label: '攻击瞬态' }];
  const analysis = optimizePrecision({ source, blockFrames, budget: 1, transients });
  assert.equal(analysis.status, 'budget-exceeded');
  const minimum = analysis.minRequiredBytes;
  const previous = encode(source, blockFrames); // current fixed-precision deliverable
  const keeper = createDeliveryKeeper(previous);
  const result = keeper.submit({ source, blockFrames, budget: minimum - 1, transients });
  assert.equal(result.ok, false);
  assert.equal(result.status, 'budget-exceeded');
  assert.match(result.reason, /超出字节上限/);
  assert.equal(result.minRequiredBytes, minimum);
  assert.ok(result.shortfall >= 1);
  assert.equal(keeper.current.byteLength, previous.byteLength, '预算失败不得替换当前交付件');
  const reopened = openBlocks(keeper.current);
  assert.equal(reopened.format, 1);
  assert.equal(reopened.frames, source.samples.length);
  return {
    fixture: '可行组合超出预算', status: result.status,
    budget: minimum - 1, minRequiredBytes: minimum, shortfall: result.shortfall,
    previousBytes: previous.byteLength, keptFormat: reopened.format,
  };
}

// ---------------------------------------------------------------------------
// Fixture 5: legacy fixed-precision DAB1 blocks remain readable by the current
// decoder and windowed audition matches full decoding.
export function checkLegacyFixedBlocksReadable() {
  const source = demoSource();
  const buffer = encode(source, 256);
  const file = openBlocks(buffer);
  assert.equal(file.format, 1);
  assert.equal(file.headerSize, 16);
  assert.equal(file.index.length, 126);
  assert.deepEqual(file.index.at(-1), { start: 32000, count: 173, offset: 16766, bytes: 92 });
  const full = decode(file);
  assert.equal(full.samples.length, source.samples.length);
  for (const [begin, end] of [[0, 1], [251, 273], [32000, 32173], [16000, 16002]]) {
    const fragment = decode(file, begin, end);
    assert.deepEqual(Array.from(fragment.samples), Array.from(full.samples.slice(begin, end)));
  }
  // The legacy stream decodes to the same quality as the shipped demo metrics.
  let squared = 0;
  for (let i = 0; i < source.samples.length; i++) {
    const d = source.samples[i] - full.samples[i];
    squared += d * d;
  }
  return { fixture: '旧固定精度音块可读', format: 1, bytes: buffer.byteLength,
    blocks: file.index.length, lastBlock: file.index.at(-1), rmse: Math.sqrt(squared / source.samples.length) };
}

export function runBudgetChecks() {
  const report = {};
  report.marginal = checkMarginalShortLast();
  report.boundary = checkBoundaryTransients();
  report.unreachable = checkUnreachableClassification();
  report.budgetExceeded = checkBudgetExceededClassification();
  report.legacy = checkLegacyFixedBlocksReadable();
  return report;
}
