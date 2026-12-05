import { fromPcm } from './pcm-scale.js';

// 接头诊断的规定核对素材：从零计数共 193 帧；
// 第 63..191 帧（含两端）为 16 位 PCM 尺度 4096，其余帧为 0。
// 采样率取 16000，不影响帧位置与块界判定。
export const CLICK_FIXTURE = Object.freeze({
  frames: 193,
  highBegin: 63,
  highEnd: 191,
  pcmLevel: 4096,
  blockFrames: 64,
  minChange: 500,
  rate: 16000,
});

export function clickFixtureSource() {
  const { frames, highBegin, highEnd, pcmLevel, rate } = CLICK_FIXTURE;
  const samples = new Float32Array(frames);
  const level = fromPcm(pcmLevel);
  for (let frame = highBegin; frame <= highEnd; frame++) samples[frame] = level;
  return { rate, samples };
}
