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

// 双声道区间指标：左右分别计算，并在两个声道上池化出总体 RMS/峰值/SNR。
export function stereoMetrics(originalLeft, originalRight, recoveredLeft, recoveredRight) {
  if (originalLeft.length!==recoveredLeft.length || originalRight.length!==recoveredRight.length ||
      originalLeft.length!==originalRight.length || !originalLeft.length) {
    throw new Error('双声道误差比较需要左右同帧且等长的区间。');
  }
  const left=errorMetrics(originalLeft,recoveredLeft);
  const right=errorMetrics(originalRight,recoveredRight);
  let squared=0, energy=0, peak=0;
  const pools=[[originalLeft,recoveredLeft],[originalRight,recoveredRight]];
  for (const [original,recovered] of pools) {
    for (let i=0; i<original.length; i++) {
      const difference=Math.abs(original[i]-recovered[i]);
      squared+=difference*difference;
      energy+=original[i]*original[i];
      peak=Math.max(peak,difference);
    }
  }
  const frames=originalLeft.length;
  return {
    left,
    right,
    rms:Math.sqrt(squared/(2*frames)),
    peak,
    snr:energy && squared ? 10*Math.log10(energy/squared) : null,
  };
}
