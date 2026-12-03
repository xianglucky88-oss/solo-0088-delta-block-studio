import { encode } from './encode.js';
import { openBlocks } from './open-blocks.js';
import { decode } from './decode.js';
import { errorMetrics } from './quality.js';

export function openSession(buffer, source=null) {
  const file=openBlocks(buffer);
  if (source && (source.rate!==file.rate || source.samples.length!==file.frames)) throw new Error('原声与压缩结果的时间轴不一致。');
  return { source, file };
}

export function fromSource(source,blockFrames) {
  return openSession(encode(source,blockFrames),source);
}

export function audition(session,begin,end) {
  const recovered=decode(session.file,begin,end);
  const original=session.source?.samples.subarray(begin,end);
  return { ...recovered, original, quality:original ? errorMetrics(original,recovered.samples) : null };
}
