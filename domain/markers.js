// Marked transient regions: half-open frame ranges [start, end) with a
// maximum allowed sample error.  Error values are in normalized Float32
// sample units (the same domain as quality.errorMetrics peak).  A marker may
// instead use PCM integer units via `unit: 'pcm'` (or `maxErrorPcm`).
export function normalizeTransients(transients, frames) {
  if (transients === undefined || transients === null) return [];
  if (!Array.isArray(transients)) throw new Error('瞬态区必须是数组。');
  return transients.map((marker, index) => {
    if (!marker || !Number.isInteger(marker.start) || !Number.isInteger(marker.end)) {
      throw new Error(`第 ${index + 1} 个瞬态区的起止帧必须是整数。`);
    }
    const { start, end } = marker;
    if (start < 0 || end > frames || start >= end) {
      throw new Error(`第 ${index + 1} 个瞬态区 [${start}, ${end}) 超出录音范围或为空。`);
    }
    let unit = marker.unit === 'pcm' ? 'pcm' : 'float';
    let maxError = marker.maxError;
    if (maxError === undefined && marker.maxErrorPcm !== undefined) {
      maxError = marker.maxErrorPcm;
      unit = 'pcm';
    }
    if (typeof maxError !== 'number' || !Number.isFinite(maxError) || maxError < 0) {
      throw new Error(`第 ${index + 1} 个瞬态区的最大样值误差必须是非负有限数。`);
    }
    if (unit === 'pcm' && !Number.isInteger(maxError)) {
      throw new Error(`第 ${index + 1} 个瞬态区的 PCM 误差上限必须是整数个样值量化级。`);
    }
    return { index, start, end, maxError, unit, label: marker.label ?? `瞬态${index + 1}` };
  });
}

// Intersection of a block's frame range with a marker, or null when disjoint.
export function markerBlockSpan(marker, record) {
  const lo = Math.max(marker.start, record.start);
  const hi = Math.min(marker.end, record.start + record.count);
  return lo < hi ? { lo, hi, first: lo - record.start, last: hi - record.start } : null;
}
