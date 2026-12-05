import { readWave } from './wave-read.js';
import { monoSource } from './mono-source.js';
import { stereoSource } from './stereo-source.js';

// 按 WAV 实际声道数选择单/双声道领域来源；.dab 容器不走这里。
export function audioSource(buffer) {
  const { tracks } = readWave(buffer);
  return tracks.length === 2 ? stereoSource(buffer) : monoSource(buffer);
}

export { monoSource, stereoSource };
