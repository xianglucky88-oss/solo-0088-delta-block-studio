import { byId } from './dom.js';
import { reportFailure } from './notice.js';

// WAV 解析在领域层仍受 wave-read 的 8 MB 约束；DAB 剪接交付件可能由多个
// 音块接成，体积更大，这里只放宽浏览器读取前的通用守卫，超大 WAV 仍由领域层拒绝。
const maxImportBytes = 64_000_000;

export function attachAudioFile(id, receive) {
  const element = byId(id);
  let generation = 0;
  element.onchange = () => reportFailure(async () => {
    const request = ++generation;
    const file = element.files[0];
    element.value = '';
    if (!file) return;
    if (file.size > maxImportBytes) throw new Error('音频文件超过 64 MB。');
    const buffer = await file.arrayBuffer();
    if (request === generation) receive(buffer, file.name);
  });
  return () => { generation++; };
}
