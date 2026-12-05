export function bitBudget(file) {
  const bytes=file.buffer.byteLength;
  const channels=file.channels ?? 1;
  const segments=file.index.length;
  // DAB2 的每个段含两个配对组件块；DAB1 的索引项本身就是音块。
  const blocks=file.format==='dab2' ? segments*2 : segments;
  return {
    bytes,
    channels,
    blocks,
    segments,
    bitsPerFrame:8*bytes/file.frames,
    bitsPerSample:8*bytes/(file.frames*channels),
    ratio:file.frames*channels*2/bytes,
  };
}
