export function validRate(rate) {
  return Number.isInteger(rate) && rate >= 8000 && rate <= 96000;
}

export function waveFormat(format) {
  if (!format || format.byteLength < 16 || format.getUint16(0, true) !== 1 || format.getUint16(14, true) !== 16) {
    throw new Error('需要 16 位线性 PCM 音频。');
  }
  const channels = format.getUint16(2, true);
  const rate = format.getUint32(4, true);
  const stride = format.getUint16(12, true);
  if (![1, 2].includes(channels) || !validRate(rate) || stride !== channels * 2 || format.getUint32(8, true) !== stride * rate) {
    throw new Error('WAV 采样率或声道布局不受支持。');
  }
  return { channels, rate, stride };
}
