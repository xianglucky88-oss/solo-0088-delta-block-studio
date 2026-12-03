export function tag(view, offset) {
  return String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
}

export function writeTag(view, offset, text) {
  for (let index = 0; index < 4; index++) view.setUint8(offset + index, text.charCodeAt(index));
}

export function riffChunks(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 12 || tag(view, 0) !== 'RIFF' || tag(view, 8) !== 'WAVE') throw new Error('需要 RIFF/WAVE 文件。');
  const size = view.getUint32(4, true) + 8;
  if (size > view.byteLength || size < 12) throw new Error('WAV 声明长度不符。');
  const chunks = new Map();
  for (let offset = 12; offset < size;) {
    if (offset + 8 > size) throw new Error('WAV 数据块头不完整。');
    const name = tag(view, offset);
    const length = view.getUint32(offset + 4, true);
    const begin = offset + 8;
    const end = begin + length + (length % 2);
    if (end > size) throw new Error('WAV 数据块长度越界。');
    if (!chunks.has(name)) chunks.set(name, new DataView(buffer, begin, length));
    offset = end;
  }
  return chunks;
}
