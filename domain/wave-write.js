import { writeTag } from './riff.js';
import { validRate } from './wave-format.js';
import { toPcm } from './pcm-scale.js';

export function writeWave(rate, tracks) {
  const frames = tracks[0]?.length;
  if (!validRate(rate) || ![1, 2].includes(tracks.length) || !frames || tracks.some(track => track.length !== frames)) {
    throw new Error('导出 PCM 的采样率或声道长度不一致。');
  }
  const stride = tracks.length * 2;
  const view = new DataView(new ArrayBuffer(44 + stride * frames));
  writeTag(view, 0, 'RIFF');
  view.setUint32(4, view.byteLength - 8, true);
  writeTag(view, 8, 'WAVE');
  writeTag(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, tracks.length, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * stride, true);
  view.setUint16(32, stride, true);
  view.setUint16(34, 16, true);
  writeTag(view, 36, 'data');
  view.setUint32(40, stride * frames, true);
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < tracks.length; channel++) {
      view.setInt16(44 + frame * stride + 2 * channel, toPcm(tracks[channel][frame]), true);
    }
  }
  return view.buffer;
}
