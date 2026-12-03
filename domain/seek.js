export function interval(frames, begin, end) {
  if (![begin,end].every(Number.isInteger) || begin<0 || end>frames || begin>=end) throw new Error('试听区间须为音频内的非空样帧范围。');
  return { begin, end };
}

export function seekBlocks(file, begin, end) {
  interval(file.frames,begin,end);
  const first=Math.floor(begin/file.blockFrames), last=Math.floor((end-1)/file.blockFrames);
  return file.index.slice(first,last+1);
}
