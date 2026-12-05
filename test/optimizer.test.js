import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizePrecision, enumeratePlans, blockRanges,
} from '../domain/optimizer.js';
import { optimizeDelivery } from '../domain/delivery.js';
import { encodePlan } from '../domain/plan-encode.js';
import { PRECISIONS, PRECISIONS_DUAL } from '../domain/precision.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { checksum } from '../domain/block-checksum.js';

// Deterministic PRNG so the cross-checks are reproducible.
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomSource(seed, frames) {
  const rand = mulberry32(seed);
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    samples[i] = 0.02 * Math.sin(2 * Math.PI * 220 * i / 16000)
      + (rand() - 0.5) * 0.01;
  }
  // A few shaped transients at random positions.
  for (let k = 0; k < 3; k++) {
    const center = 20 + Math.floor(rand() * (frames - 40));
    const amp = 0.2 + rand() * 0.6;
    const width = 3 + Math.floor(rand() * 8);
    for (let i = Math.max(0, center - width * 3); i < Math.min(frames, center + width * 3); i++) {
      samples[i] += amp * Math.exp(-((i - center) ** 2) / (2 * width * width))
        * Math.sin(2 * Math.PI * 700 * i / 16000);
    }
  }
  return { rate: 16000, samples };
}

function bestExhaustive(source, blockFrames, budget, markers, ladder) {
  const plans = enumeratePlans(source, blockFrames, budget, markers, ladder)
    .filter(p => p.feasible)
    .sort((a, b) => a.sse - b.sse || a.bytes - b.bytes);
  return plans[0] ?? null;
}

test('DP optimum matches exhaustive enumeration across random fixtures', () => {
  const configs = [
    { seed: 1, frames: 200, bf: 64, ladder: PRECISIONS_DUAL, budgets: [200, 260, 400, 100000] },
    { seed: 2, frames: 333, bf: 64, ladder: PRECISIONS, budgets: [250, 400, 800, 100000] },
    { seed: 3, frames: 512, bf: 128, ladder: PRECISIONS_DUAL, budgets: [600, 800, 1200, 100000] },
    { seed: 4, frames: 137, bf: 128, ladder: PRECISIONS, budgets: [300, 500, 100000] },
    { seed: 5, frames: 64, bf: 64, ladder: PRECISIONS, budgets: [120, 200, 100000] },
  ];
  for (const cfg of configs) {
    const source = randomSource(cfg.seed, cfg.frames);
    const rand = mulberry32(cfg.seed + 99);
    const markers = [];
    const markerCount = 1 + Math.floor(rand() * 2);
    for (let k = 0; k < markerCount; k++) {
      const start = Math.floor(rand() * (cfg.frames - 20));
      const end = Math.min(cfg.frames, start + 6 + Math.floor(rand() * 20));
      markers.push({ start, end, maxError: 0.005 + rand() * 0.05 });
    }
    for (const budget of cfg.budgets) {
      const result = optimizePrecision({ source, blockFrames: cfg.bf, budget, transients: markers, precisions: cfg.ladder });
      const exhaustive = bestExhaustive(source, cfg.bf, budget, markers, cfg.ladder);
      if (!exhaustive) {
        assert.ok(!result.ok, `seed ${cfg.seed} budget ${budget}: expected infeasible`);
        assert.ok(['transient-unreachable', 'budget-exceeded'].includes(result.status));
        continue;
      }
      assert.equal(result.ok, true, `seed ${cfg.seed} budget ${budget}: ${result.reason}`);
      assert.deepEqual(result.modes, exhaustive.modes,
        `seed ${cfg.seed} budget ${budget}: modes ${result.modes} vs exhaustive ${exhaustive.modes}`);
      assert.ok(Math.abs(result.totalSse - exhaustive.sse) <= 1e-10 * Math.max(1, exhaustive.sse));
      assert.equal(result.bytes, exhaustive.bytes);
      assert.ok(result.bytes <= budget);
      for (const m of result.markers) assert.ok(m.ok, `marker ${m.index} violates ${m.observed} > ${m.maxError}`);
    }
  }
});

test('byte accounting includes header, mode table, block overhead and short last block', () => {
  const source = randomSource(7, 300); // 2 full 128 + last 44 with BF=128 -> 3 blocks
  const bf = 128;
  const result = optimizeDelivery({ source, blockFrames: bf, budget: 100000, precisions: PRECISIONS });
  assert.equal(result.ok, true);
  const ranges = blockRanges(300, bf);
  const ladder = PRECISIONS;
  let expected = 16 + ranges.length; // DAB2 base header + one width byte/block
  result.modes.forEach((mode, b) => {
    const precision = ladder[mode];
    expected += 6 + Math.ceil(((ranges[b].count - 1) * precision.bits) / 8);
  });
  assert.equal(result.buffer.byteLength, expected);
  assert.equal(result.bytes, expected);
  const file = openBlocks(result.buffer);
  assert.equal(file.buffer.byteLength, expected);
  assert.deepEqual(file.precisionWidths, result.modes.map(m => ladder[m].bits));
  assert.equal(file.index.at(-1).count, 44, '末块保留实际样本数');
});

test('assembled file decodes to the planned samples and arbitrary windows match full decode', () => {
  const source = randomSource(11, 900);
  const bf = 64;
  const markers = [{ start: 120, end: 180, maxError: 0.02 }, { start: 700, end: 760, maxError: 0.01 }];
  const result = optimizeDelivery({ source, blockFrames: bf, budget: 4000, transients: markers, precisions: PRECISIONS });
  assert.equal(result.ok, true, result.reason);
  const file = openBlocks(result.buffer);
  const full = decode(file);
  assert.equal(full.samples.length, source.samples.length);
  const rand = mulberry32(123);
  for (let w = 0; w < 40; w++) {
    const begin = Math.floor(rand() * source.samples.length);
    const end = Math.min(source.samples.length, begin + 1 + Math.floor(rand() * 120));
    const fragment = decode(file, begin, end);
    assert.deepEqual(Array.from(fragment.samples), Array.from(full.samples.slice(begin, end)),
      `window [${begin},${end}) mismatch`);
  }
  // Every marker sample meets its limit in the FULL file decode.
  for (const marker of markers) {
    for (let i = marker.start; i < marker.end; i++) {
      assert.ok(Math.abs(source.samples[i] - full.samples[i]) <= marker.maxError + 1e-12);
    }
  }
});

test('crossing a block boundary constrains both adjacent blocks', () => {
  const source = randomSource(21, 256);
  const bf = 64; // boundary at 128
  // Tight marker centered on the boundary; the optimizer must raise whichever
  // blocks are needed on both sides and the delivered file must pass.
  const markers = [{ start: 120, end: 136, maxError: 0.004 }];
  const analysis = optimizePrecision({ source, blockFrames: bf, budget: 100000, transients: markers });
  if (analysis.ok) {
    const delivery = optimizeDelivery({ source, blockFrames: bf, budget: analysis.bytes, transients: markers });
    assert.ok(delivery.ok);
    const touched = delivery.markerChecks[0].hits.map(h => h.block).sort((a, b) => a - b);
    assert.ok(touched.includes(64), 'left block (start 64) touched');
    assert.ok(touched.includes(128), 'right block (start 128) touched');
    assert.ok(delivery.markerChecks[0].ok);
  } else {
    assert.equal(analysis.status, 'transient-unreachable');
  }
});

test('invalid requests throw with clear errors instead of corrupting state', () => {
  const source = randomSource(31, 128);
  assert.throws(() => optimizePrecision({ source, blockFrames: 128, budget: -1 }), /非负整数/);
  assert.throws(() => optimizePrecision({ source, blockFrames: 999, budget: 100 }), /越界/);
  assert.throws(() => optimizePrecision({ source, blockFrames: 128, budget: 100,
    transients: [{ start: 10, end: 999, maxError: 0.01 }] }), /瞬态区/);
  assert.throws(() => optimizePrecision({ source, blockFrames: 128, budget: 100,
    transients: [{ start: 5, end: 5, maxError: 0.01 }] }), /瞬态区/);
  assert.throws(() => encodePlan(source, 64, [0]), /精度组合必须包含/);
  assert.throws(() => encodePlan(source, 128, [9]), /未知音块精度级别/);
});

test('DAB2 wide-block padding bits are validated and checksum protects payload', () => {
  const source = randomSource(41, 3); // one block of count 3 with BF >= 3? use BF=64 -> single block count 3
  const { buffer, index } = encodePlan(source, 64, [1], PRECISIONS); // level1 = 6-bit
  const record = index[0];
  assert.equal(record.bits, 6);
  assert.equal(record.bytes, 6 + Math.ceil((3 - 1) * 6 / 8)); // 6 + 2 = 8
  assert.doesNotThrow(() => openBlocks(buffer));
  // Corrupt a payload byte -> checksum failure.
  const damaged = buffer.slice(0);
  new Uint8Array(damaged)[record.offset + 4] ^= 0x01;
  assert.throws(() => openBlocks(damaged), /校验/);
  // Inject illegal tail padding (top bits of last payload byte) and fix the
  // checksum so the padding validator is reached.
  const bad = buffer.slice(0);
  const bytes = new Uint8Array(bad);
  const payloadLast = record.offset + record.bytes - 3; // last payload byte (checksum is final 2)
  bytes[payloadLast] |= 0xc0; // 2 unused high bits for 2 codes*6=12 bits in 2 bytes
  const view = new DataView(bad);
  view.setUint16(record.offset + record.bytes - 2, checksum(bytes.subarray(record.offset, record.offset + record.bytes - 2)), true);
  assert.throws(() => openBlocks(bad), /填充位/);
});
