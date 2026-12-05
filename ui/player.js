import { writeWave } from '../domain/wave-write.js';

export function audioPlayer(element) {
  let url;
  return {
    // tracks 可为单条 Float32Array，或 [左轨, 右轨] 数组；WAV 声道顺序固定。
    async play(tracks, rate) {
      element.pause();
      if (url) URL.revokeObjectURL(url);
      const list = Array.isArray(tracks) ? tracks : [tracks];
      url = URL.createObjectURL(new Blob([writeWave(rate, list)], { type: 'audio/wav' }));
      element.src = url;
      await element.play();
    },
    clear() {
      element.pause();
      element.removeAttribute('src');
      element.load();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    },
  };
}
