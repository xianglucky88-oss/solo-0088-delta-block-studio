import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode } from '../domain/encode.js';
import { fromSource } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import {
  optimizePrecision, optimizeBudget, allocatePrecision, planPrecision,
  optimizeDelivery, createDeliveryKeeper, encodePlan, PRECISIONS,
} from '../domain/bit-budget.js';
import { marginalFixture } from '../tools/budget-scenarios.js';

test('encode accepts per-block modes, a single level, or an options object', () => {
  const { source, blockFrames } = marginalFixture();
  const modes = [0, 0, 1, 0, 0, 0, 0];

  const viaArray = encode(source, blockFrames, modes);
  const fileA = openBlocks(viaArray);
  assert.equal(fileA.format, 2);
  // Default ladder: index 1 is the 6-bit level (the dual ladder maps 1 -> 8).
  assert.deepEqual(fileA.precisionWidths, [4, 4, 6, 4, 4, 4, 4]);
  assert.equal(decode(fileA).samples.length, source.samples.length);

  const viaDual = encode(source, blockFrames, { modes, precisions: [PRECISIONS[0], PRECISIONS[2]] });
  assert.deepEqual(openBlocks(viaDual).precisionWidths, [4, 4, 8, 4, 4, 4, 4]);

  const viaLevel = encode(source, blockFrames, 2);
  const fileB = openBlocks(viaLevel);
  assert.deepEqual(fileB.precisionWidths, Array(7).fill(8));

  const viaOptions = encode(source, blockFrames, { modes, precisions: PRECISIONS });
  assert.deepEqual(openBlocks(viaOptions).precisionWidths, fileA.precisionWidths);

  const session = fromSource(source, blockFrames, { modes });
  assert.equal(session.file.format, 2);
  assert.equal(session.source, source);

  // Two-argument call remains the byte-identical legacy DAB1 path.
  const legacy = encode(source, blockFrames);
  assert.equal(openBlocks(legacy).format, 1);
});

test('bit-budget module exposes the planning API under several names', () => {
  for (const fn of [optimizePrecision, optimizeBudget, allocatePrecision, planPrecision,
    optimizeDelivery, createDeliveryKeeper, encodePlan]) {
    assert.equal(typeof fn, 'function');
  }
  const { source, blockFrames } = marginalFixture();
  const viaAlias = optimizeBudget({ source, blockFrames, budget: 532, precisions: [PRECISIONS[0], PRECISIONS[2]] });
  assert.equal(viaAlias.ok, true);
  assert.deepEqual(viaAlias.modes, [0, 0, 1, 0, 0, 0, 0]);
});
