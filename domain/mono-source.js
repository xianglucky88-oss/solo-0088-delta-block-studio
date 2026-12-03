import { readWave } from './wave-read.js';

export function monoSource(buffer) {
  const { rate, tracks } = readWave(buffer);
  if (tracks.length !== 1) throw new Error('差分编码需要单声道 WAV。');
  return { rate, samples:tracks[0] };
}
