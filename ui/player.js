import { writeWave } from '../domain/wave-write.js';

export function audioPlayer(element) {
  let url;
  return {
    async play(samples, rate) {
      element.pause();
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([writeWave(rate, [samples])], { type: 'audio/wav' }));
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
