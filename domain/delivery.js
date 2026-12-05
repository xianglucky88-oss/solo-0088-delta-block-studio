import { optimizePrecision, sumSquared } from './optimizer.js';
import { encodePlan } from './plan-encode.js';
import { openBlocks } from './open-blocks.js';
import { decode } from './decode.js';
import { normalizeTransients, markerBlockSpan } from './markers.js';
import { toPcm } from './pcm-scale.js';

// Normalize a previous valid deliverable to its ArrayBuffer.  Accepts
// ArrayBuffer, typed arrays, an opened file `{ buffer }`, or a session
// `{ file: { buffer } }`.
export function normalizePrevious(previous) {
  if (previous === null || previous === undefined) return null;
  if (previous instanceof ArrayBuffer) return previous;
  if (ArrayBuffer.isView(previous)) {
    return previous.buffer.slice(previous.byteOffset, previous.byteOffset + previous.byteLength);
  }
  if (previous?.buffer instanceof ArrayBuffer) return previous.buffer;
  if (previous?.file?.buffer instanceof ArrayBuffer) return previous.file.buffer;
  throw new Error('上一份有效交付件必须是 DAB 缓冲区或已打开的音块文件。');
}

function verifyDelivered(source, buffer, transients) {
  const file = openBlocks(buffer);
  const full = decode(file);
  if (full.samples.length !== source.samples.length) throw new Error('交付件帧数与录音不一致。');
  const measuredSse = sumSquared(source.samples, full.samples);
  const markers = normalizeTransients(transients, source.samples.length);
  const markerChecks = markers.map(marker => {
    let floatPeak = 0;
    let pcmPeak = 0;
    const hits = [];
    for (const record of file.index) {
      const span = markerBlockSpan(marker, record);
      if (!span) continue;
      const window = decode(file, span.lo, span.hi);
      for (let i = 0; i < window.samples.length; i++) {
        const frame = span.lo + i;
        floatPeak = Math.max(floatPeak, Math.abs(source.samples[frame] - window.samples[i]));
        pcmPeak = Math.max(pcmPeak, Math.abs(toPcm(source.samples[frame]) - toPcm(window.samples[i])));
      }
      hits.push({ block: record.start, begin: span.lo, end: span.hi, bits: record.bits ?? 4 });
    }
    const observed = marker.unit === 'pcm' ? pcmPeak : floatPeak;
    return { index: marker.index, label: marker.label, start: marker.start, end: marker.end,
      maxError: marker.maxError, unit: marker.unit, observed, floatPeak, pcmPeak,
      ok: observed <= marker.maxError, hits };
  });
  // Every arbitrary window decode must equal the matching slice of the full
  // decode (the seek/audition consistency invariant).
  const consistencyWindows = [];
  for (const point of [0, 1, Math.floor(source.samples.length / 2), source.samples.length - 1]) {
    const begin = Math.max(0, point - 3);
    const end = Math.min(source.samples.length, point + 4);
    const fragment = decode(file, begin, end);
    const expected = full.samples.subarray(begin, end);
    let equal = fragment.samples.length === expected.length;
    for (let i = 0; equal && i < expected.length; i++) {
      if (fragment.samples[i] !== expected[i]) equal = false;
    }
    consistencyWindows.push({ begin, end, blocks: fragment.blocks, equal });
  }
  return { file, decoded: full, measuredSse, markerChecks, consistencyWindows };
}

// Run the constrained optimization and, only on success, assemble and
// independently verify the new DAB2 deliverable.  On either business failure
// the previous deliverable is returned untouched (and nothing is written).
// Accepts optimizeDelivery(request) or optimizeDelivery(source, options).
export function optimizeDelivery(input, maybeOptions) {
  const request = input && ArrayBuffer.isView(input.samples)
    ? { source: input, ...(maybeOptions ?? {}) }
    : (input ?? {});
  const analysis = optimizePrecision(request);
  const previousBuffer = normalizePrevious(request.previous ?? null);
  if (!analysis.ok) {
    return {
      ...analysis, ok: false, delivered: false,
      previous: previousBuffer,
      previousBytes: previousBuffer?.byteLength ?? 0,
      keptPrevious: Boolean(previousBuffer),
    };
  }
  const transients = request.transients ?? request.markers ?? request.regions ?? [];
  const encoded = encodePlan(request.source, request.blockFrames ?? request.blockLength, analysis.modes,
    request.precisions ?? request.ladder);
  const verification = verifyDelivered(request.source, encoded.buffer, transients);
  const markerOk = verification.markerChecks.every(m => m.ok);
  const windowsOk = verification.consistencyWindows.every(w => w.equal);
  if (!markerOk || !windowsOk) {
    // Defensive: the plan said feasible but the assembled file disagrees.
    return {
      ...analysis, ok: false, status: 'verification-failed', delivered: false,
      reason: '交付件复核未通过，已保留上一份有效交付件。',
      verification, previous: previousBuffer, previousBytes: previousBuffer?.byteLength ?? 0,
      keptPrevious: Boolean(previousBuffer),
    };
  }
  return {
    ...analysis,
    ok: true, delivered: true,
    buffer: encoded.buffer,
    bytes: encoded.buffer.byteLength,
    file: verification.file,
    decodedSamples: verification.decoded.samples,
    measuredSse: verification.measuredSse,
    markerChecks: verification.markerChecks,
    consistencyWindows: verification.consistencyWindows,
    previous: previousBuffer,
    previousBytes: previousBuffer?.byteLength ?? 0,
  };
}

// Stateful keeper: holds the last VALID deliverable and only replaces it
// with a newly verified one.  Mirrors the product rule "keep the previous
// valid deliverable" when the two limits cannot both be met.
export function createDeliveryKeeper(initial = null) {
  let current = normalizePrevious(initial);
  return {
    get current() { return current; },
    get bytes() { return current?.byteLength ?? 0; },
    submit(input, maybeOptions) {
      const request = input && ArrayBuffer.isView(input.samples)
        ? { source: input, ...(maybeOptions ?? {}) }
        : (input ?? {});
      const result = optimizeDelivery({ ...request, previous: current });
      if (result.ok) current = result.buffer;
      // On failure `current` is intentionally left exactly as before.
      return result;
    },
  };
}

// Convenience aliases.
export const optimizeBudgetDelivery = optimizeDelivery;
export const deliverBestPlan = optimizeDelivery;
