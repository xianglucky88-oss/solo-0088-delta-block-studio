// Compatibility entry point: the constrained per-block precision optimizer
// lives in ./optimizer.js and is also re-exported from ./bit-budget.js.
export * from './optimizer.js';
export {
  optimizeDelivery, createDeliveryKeeper, normalizePrevious,
  optimizeBudgetDelivery, deliverBestPlan,
} from './delivery.js';
export { encodePlan } from './plan-encode.js';
export {
  PRECISIONS_DUAL, PRECISION_4, PRECISION_6, PRECISION_8,
  precisionAt, normalizeLadder, blockBytesAt,
} from './precision.js';
