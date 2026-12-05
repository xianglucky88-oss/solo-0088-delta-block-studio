// Lightweight onset/transient suggester for the UI marker editor.  It finds
// short windows whose energy/peak jumps sharply above the preceding bed and
// merges nearby hits into editable [start, end) regions.  The optimizer itself
// only consumes explicitly supplied markers; this is a convenience helper.
export function detectTransients(samples, options = {}) {
  const {
    windowFrames = 16,
    hop = 8,
    peakThreshold = 0.08,
    fluxThreshold = 0.01,
    pad = 12,
    mergeGap = 48,
  } = options;
  const n = samples.length;
  const windows = [];
  for (let start = 0; start + windowFrames <= n; start += hop) {
    let energy = 0;
    let peak = 0;
    for (let i = start; i < start + windowFrames; i++) {
      const v = samples[i];
      energy += v * v;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
    }
    windows.push({ start, rms: Math.sqrt(energy / windowFrames), peak });
  }
  const hits = [];
  for (let k = 1; k < windows.length; k++) {
    const previous = windows[k - 1].rms;
    const current = windows[k].rms;
    const flux = current - previous;
    if (windows[k].peak >= peakThreshold && flux >= fluxThreshold) {
      hits.push(windows[k].start);
    }
  }
  // Merge hit starts that are close, then pad each region.
  const regions = [];
  for (const hit of hits) {
    const last = regions.at(-1);
    if (last && hit - last.start <= mergeGap) {
      last.end = Math.max(last.end, hit + windowFrames + pad);
    } else {
      regions.push({ start: Math.max(0, hit - pad), end: Math.min(n, hit + windowFrames + pad), peak: 0 });
    }
  }
  // Recompute peak per region for display.
  for (const region of regions) {
    let peak = 0;
    for (let i = region.start; i < region.end; i++) peak = Math.max(peak, Math.abs(samples[i]));
    region.peak = peak;
  }
  return regions.map(({ start, end, peak }) => ({ start, end, peak }));
}
