import { byId } from './dom.js';
import { reportFailure } from './notice.js';
import { maxWavBytes } from '../domain/wave-read.js';
import { RANGE_HEADER_BYTES, RANGE_MAGIC } from '../domain/range-format.js';
import { fileRangeSource } from '../domain/range-source.js';

export function attachAudioFile(id, receive) {
  const element = byId(id);
  let generation = 0;
  element.onchange = () => reportFailure(async () => {
    const request = ++generation;
    const file = element.files[0];
    element.value = '';
    if (!file) return;
    if (file.size > maxWavBytes) throw new Error('音频文件超过 8 MB。');
    const buffer = await file.arrayBuffer();
    if (request === generation) receive(buffer, file.name);
  });
  return () => { generation++; };
}

// 新交付入口：先做一次 32 字节的小范围读取嗅探魔数。
// DABX → 不整文件读入，把 File 的字节范围源交给 range 回调；
// 其余（含原 DAB1 .dab 与 WAV）→ 整读缓冲区走原严格打开/导入路径。
export function attachDeliveryFile(id, handlers) {
  const element = byId(id);
  let generation = 0;
  element.onchange = () => reportFailure(async () => {
    const request = ++generation;
    const file = element.files[0];
    element.value = '';
    if (!file) return;
    const headBuffer = await file.slice(0, RANGE_HEADER_BYTES).arrayBuffer();
    if (request !== generation) return;
    const head = new Uint8Array(headBuffer);
    const isRange = head.byteLength >= 4
      && new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0, true) === RANGE_MAGIC;
    if (isRange) {
      await handlers.range?.(fileRangeSource(file), file.name);
      return;
    }
    if (file.size > maxWavBytes) throw new Error('音频文件超过 8 MB。');
    const buffer = await file.arrayBuffer();
    if (request === generation) await handlers.legacy?.(buffer, file.name);
  });
  return () => { generation++; };
}
