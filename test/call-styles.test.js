import { test } from 'node:test';
import assert from 'node:assert/strict';
import { optimizePrecision } from '../domain/optimizer.js';
import { optimizeDelivery, createDeliveryKeeper, normalizePrevious } from '../domain/delivery.js';
import { encode } from '../domain/encode.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { PRECISION_4, PRECISION_8 } from '../domain/precision.js';
import { marginalFixture } from '../tools/budget-scenarios.js';

test('optimizePrecision accepts (source, options) and option aliases', () => {
  const { source, blockFrames } = marginalFixture();
  const dual = [PRECISION_4, PRECISION_8];
  // Positional source + options using alias names blockLength/maxBytes/markers/ladder.
  const viaAliases = optimizePrecision(source, {
    blockLength: blockFrames,
    maxBytes: 532,
    markers: [],
    ladder: dual,
  });
  assert.equal(viaAliases.ok, true, viaAliases.reason);
  assert.deepEqual(viaAliases.modes, [0, 0, 1, 0, 0, 0, 0]);
  assert.equal(viaAliases.bytes, 532);
  // Canonical request form with canonical option names gives the same plan.
  const canonical = optimizePrecision({ source, blockFrames, budget: 532, precisions: dual });
  assert.deepEqual(canonical.modes, viaAliases.modes);
});

test('PCM-unit transient limits are enforced in integer quantization levels', () => {
  const bf = 64;
  const frames = 200;
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i++) samples[i] = 0.02 * Math.sin(2 * Math.PI * 300 * i / 16000);
  // A shaped burst that the 8-bit mode tracks to within a few PCM levels.
  const center = 100;
  for (let i = center - 24; i < center + 24; i++) {
    samples[i] += 0.5 * Math.exp(-((i - center) ** 2) / 98) * Math.sin(2 * Math.PI * 800 * i / 16000);
  }
  const source = { rate: 16000, samples };
  // Generous PCM tolerance (e.g. 400 quantization levels ~ 0.012 float).
  const markers = [{ start: 90, end: 112, maxError: 400, unit: 'pcm' }];
  const plan = optimizePrecision({ source, blockFrames: bf, budget: 100000, transients: markers });
  assert.equal(plan.ok, true, plan.reason);
  assert.equal(plan.markers[0].unit, 'pcm');
  assert.ok(plan.markers[0].pcmPeak <= 400);
  assert.ok(plan.markers[0].floatPeak <= 400 / 32768 + 1e-9);
  const delivery = optimizeDelivery(source, { blockFrames: bf, budget: plan.bytes, transients: markers });
  assert.equal(delivery.ok, true);
  assert.ok(delivery.markerChecks[0].ok);
});

test('previous deliverable accepts session/file wrappers and DAB2 buffers', () => {
  const { source, blockFrames } = marginalFixture();
  const dab1 = encode(source, blockFrames);
  const sessionLike = { file: { buffer: dab1 } };
  const normalized = normalizePrevious(sessionLike);
  assert.ok(normalized instanceof ArrayBuffer);
  assert.equal(normalized.byteLength, dab1.byteLength);

  const keeper = createDeliveryKeeper(sessionLike);
  assert.equal(keeper.bytes, dab1.byteLength);
  // A failed submission keeps the DAB1 buffer.
  const failed = keeper.submit(source, {
    blockFrames, budget: 1,
    transients: [{ start: 0, end: 10, maxError: 1e-9 }],
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.status, 'transient-unreachable');
  assert.equal(keeper.current, dab1);
  assert.equal(openBlocks(keeper.current).format, 1);

  // A successful submission replaces with a verified DAB2 buffer; the old
  // DAB1 buffer itself remains independently readable.
  const ok = keeper.submit({ source, blockFrames, budget: 532, precisions: undefined });
  // Default 3-level ladder at budget 532: the marginal plan under the
  // default ladder differs (index 1 = 6-bit); just assert a valid DAB2.
  assert.equal(ok.ok, true, ok.reason);
  assert.equal(openBlocks(keeper.current).format, 2);
  assert.equal(openBlocks(dab1).format, 1);
  const full = decode(openBlocks(keeper.current));
  assert.equal(full.samples.length, source.samples.length);
});
