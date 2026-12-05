export function interval(frames, begin, end) {
  if (![begin,end].every(Number.isInteger) || begin<0 || end>frames || begin>=end) throw new Error('试听区间须为音频内的非空样帧范围。');
  return { begin, end };
}

// 索引始终是覆盖 [0, frames) 的连续块序列（传统文件按 blockFrames 均匀切分，
// 剪接交付件由索引表给出每块的实际起点与长度）。按相交关系取块，
// 保证剪接点两侧的任意定位窗口都只命中真正相交的独立音块。
export function seekBlocks(file, begin, end) {
  interval(file.frames,begin,end);
  const index=file.index;
  let first=0;
  while (first<index.length && index[first].start+index[first].count<=begin) first++;
  if (first===index.length) throw new Error('试听区间须为音频内的非空样帧范围。');
  let last=first;
  while (last+1<index.length && index[last+1].start<end) last++;
  return index.slice(first,last+1);
}
