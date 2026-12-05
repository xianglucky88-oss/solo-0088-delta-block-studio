import { readWave } from './wave-read.js';

// 导入双声道 16 位 PCM WAV，保留采样率与左右样本序列。
// 单声道 WAV 仍由 monoSource 处理并继续拒绝双声道来源（见 demo wav）。
export function stereoSource(buffer) {
  const { rate, tracks } = readWave(buffer);
  if (tracks.length !== 2) throw new Error('双声道压缩需要立体声 WAV。');
  const [left, right] = tracks;
  return { rate, channels: 2, tracks, left, right, frames: left.length };
}

export function isStereoSource(source) {
  if (!source || typeof source !== 'object') return false;
  if (source.channels === 2) return true;
  if (Array.isArray(source.tracks) && source.tracks.length === 2) return true;
  if (source.left && source.right) return true;
  // 允许 { samples: [leftTrack, rightTrack] } 形态。
  return Array.isArray(source.samples) && source.samples.length === 2 &&
    (ArrayBuffer.isView(source.samples[0]) || Array.isArray(source.samples[0]));
}

// 从多种素材形态中取出始终对应的 [左轨, 右轨]。
export function stereoTracks(source) {
  if (Array.isArray(source?.tracks) && source.tracks.length === 2) {
    return [source.tracks[0], source.tracks[1]];
  }
  if (source?.left && source?.right) return [source.left, source.right];
  if (Array.isArray(source?.samples) && source.samples.length === 2 && !ArrayBuffer.isView(source.samples)) {
    return [source.samples[0], source.samples[1]];
  }
  throw new Error('双声道素材需要提供左右两条样本轨（left/right 或 tracks）。');
}

export function stereoFrameCount(source) {
  if (Number.isInteger(source?.frames)) return source.frames;
  const [left] = stereoTracks(source);
  return left.length;
}
