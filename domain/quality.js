export function errorMetrics(original,recovered) {
  if (original.length!==recovered.length || !original.length) throw new Error('误差比较需要相同的样帧区间。');
  let squared=0, peak=0, energy=0;
  for (let i=0; i<original.length; i++) {
    const difference=Math.abs(original[i]-recovered[i]);
    squared+=difference**2;
    energy+=original[i]**2;
    peak=Math.max(peak,difference);
  }
  return { rms:Math.sqrt(squared/original.length), peak, snr:energy && squared ? 10*Math.log10(energy/squared) : null };
}
