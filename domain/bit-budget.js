export function bitBudget(file) {
  const bytes=file.buffer.byteLength;
  return { bytes,bitsPerFrame:8*bytes/file.frames,ratio:file.frames*2/bytes,blocks:file.index.length,
    format:file.format ?? 1,
    precisionWidths:file.precisionWidths ?? null };
}

// Budget-constrained per-block precision planning entry points.  The full
// implementation lives in the dedicated modules; re-exported here so the
// budget module is a single import point for allocation APIs.
export {
  optimizePrecision, enumeratePlans, blockRanges, sumSquared, PRECISIONS,
  optimize, optimizeBudget, allocate, allocatePrecision, planPrecision,
  choosePlan, choosePrecisionPlan, choosePrecisionCombination,
  solvePrecisionAllocation, optimizeBlockPrecision,
} from './optimizer.js';
export {
  optimizeDelivery, createDeliveryKeeper, normalizePrevious,
  optimizeBudgetDelivery, deliverBestPlan,
} from './delivery.js';
export { encodePlan } from './plan-encode.js';
export { PRECISIONS_DUAL, PRECISION_4, PRECISION_6, PRECISION_8, precisionAt } from './precision.js';
export { normalizeTransients } from './markers.js';
