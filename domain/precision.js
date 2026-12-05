import { scaleStep } from './step-law.js';
import { payloadSizeFor } from './nibble.js';

// Per-block encoding precision ladder.
//
// Every level keeps the DAB block framing (int16 seed value + uint16 seed
// step + bit-packed differential codes + uint16 checksum); only the code
// width changes.  Level 0 is the original fixed 4-bit nibble codec and uses
// the exact legacy quantizer / step adaptation, so DAB1 blocks and DAB2
// level-0 blocks decode with the same law as before.
//
// A code word stores the sign in its top bit and the magnitude in the lower
// `bits - 1` bits, matching the legacy 4-bit convention (sign bit 8).
export const PRECISION_4 = Object.freeze({
  level: 0,
  id: 'nibble4',
  label: '四位固定精度',
  bits: 4,
  signBit: 1 << 3,
  maxMagnitude: 7,
});

export const PRECISION_6 = Object.freeze({
  level: 1,
  id: 'packed6',
  label: '六位精度',
  bits: 6,
  signBit: 1 << 5,
  maxMagnitude: 31,
});

export const PRECISION_8 = Object.freeze({
  level: 2,
  id: 'byte8',
  label: '八位精度',
  bits: 8,
  signBit: 1 << 7,
  maxMagnitude: 127,
});

export const PRECISIONS = Object.freeze([PRECISION_4, PRECISION_6, PRECISION_8]);

// Two-level ladder used by the minimal marginal-allocation verification:
// standard fixed nibble blocks versus one finer byte mode.
export const PRECISIONS_DUAL = Object.freeze([PRECISION_4, PRECISION_8]);

export function precisionAt(index, ladder = PRECISIONS) {
  const resolved = normalizeLadder(ladder);
  if (!Number.isInteger(index) || index < 0 || index >= resolved.length) {
    throw new Error(`未知音块精度级别：${String(index)}。`);
  }
  return resolved[index];
}

export function normalizeLadder(precisions) {
  const ladder = precisions ?? PRECISIONS;
  if (!Array.isArray(ladder) || ladder.length === 0) throw new Error('精度阶梯不能为空。');
  return ladder;
}

// Block wire size in bytes: 6 bytes of block overhead (seed value 2 + seed
// step 2 + checksum 2) plus the width-dependent payload.  The DAB2 file
// header and its per-block mode table are accounted separately by the
// container layout.
export function blockBytesAt(frameCount, precision) {
  const bits = typeof precision === 'number' ? precision : precision.bits;
  return 6 + payloadSizeFor(frameCount, bits);
}

export function choosePrecisionCode(value, estimate, step, precision) {
  const { bits, maxMagnitude, signBit } = precision;
  if (bits === 4) {
    // Delegate to the legacy rounding/capping exactly.
    const delta = value - estimate;
    const magnitude = Math.min(maxMagnitude, Math.round(Math.abs(delta) / step));
    return magnitude | (delta < 0 && magnitude > 0 ? signBit : 0);
  }
  const delta = value - estimate;
  const magnitude = Math.min(maxMagnitude, Math.round(Math.abs(delta) / step));
  return magnitude | (delta < 0 && magnitude > 0 ? signBit : 0);
}

// Step adaptation for wider codes.  The 4-bit level uses the original
// eight-entry factor table verbatim.  Wider levels interpolate the same
// response shape across the available magnitude range: tiny codes shrink
// the step (factor 7/8) and saturated codes grow it (factor 16/8), keeping
// encoder and decoder state machines identical.
export function scalePrecisionStep(step, magnitude, precision) {
  if (precision.bits === 4) return scaleStep(step, magnitude);
  const t = Math.min(1, magnitude / precision.maxMagnitude);
  const factorNumerator = Math.round(7 + 9 * t); // 7..16 in eighths
  const scaled = Math.floor((step * factorNumerator + 4) / 8);
  return Math.min(8192, Math.max(8, scaled));
}

export function decodePrecisionDelta(state, code, precision) {
  const magnitude = code & precision.maxMagnitude;
  const delta = state.step * magnitude * (code & precision.signBit ? -1 : 1);
  state.value = Math.min(32767, Math.max(-32768, state.value + delta));
  state.step = scalePrecisionStep(state.step, magnitude, precision);
  return state.value;
}
