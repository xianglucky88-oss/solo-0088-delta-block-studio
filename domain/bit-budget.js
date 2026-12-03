export function bitBudget(file) {
  const bytes=file.buffer.byteLength;
  return { bytes,bitsPerFrame:8*bytes/file.frames,ratio:file.frames*2/bytes,blocks:file.index.length };
}
