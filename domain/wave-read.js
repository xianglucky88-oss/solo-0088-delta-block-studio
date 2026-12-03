import { riffChunks } from './riff.js';
import { waveFormat } from './wave-format.js';
import { fromPcm } from './pcm-scale.js';

export const maxWavBytes = 8_000_000;
export function readWave(buffer) {
  if (buffer.byteLength > maxWavBytes) throw new Error('WAV 文件超过 8 MB。');
  const chunks = riffChunks(buffer);
  const { channels, rate, stride } = waveFormat(chunks.get('fmt '));
  const data = chunks.get('data');
  if (!data || !data.byteLength || data.byteLength % stride) throw new Error('WAV 音频数据不完整。');
  const frames = data.byteLength / stride;
  if (frames > rate * 15) throw new Error('素材最长 15 秒。');
  const tracks = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) tracks[channel][frame] = fromPcm(data.getInt16(frame * stride + channel * 2, true));
  }
  return { rate, tracks };
}
