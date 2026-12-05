import { encode } from './encode.js';
import { openBlocks } from './open-blocks.js';
import { decode } from './decode.js';
import { decodeStereo } from './stereo-decode.js';
import { stereoTracks, stereoFrameCount, isStereoSource } from './stereo-source.js';
import { errorMetrics, stereoMetrics } from './quality.js';

function sourceRate(source) {
  return source?.rate;
}

function sourceFrames(source) {
  if (!source) return null;
  if (Number.isInteger(source.frames)) return source.frames;
  if (source.samples && ArrayBuffer.isView(source.samples)) return source.samples.length;
  return stereoFrameCount(source);
}

export function openSession(buffer, source=null) {
  const file=openBlocks(buffer);
  if (source) {
    if (sourceRate(source)!==file.rate || sourceFrames(source)!==file.frames) {
      throw new Error('原声与压缩结果的时间轴不一致。');
    }
  }
  return { source, file };
}

export function fromSource(source,blockFrames,options) {
  return openSession(encode(source,blockFrames,options),source);
}

// 显式双声道会话入口（等价于 fromSource 检测到左右轨后走 DAB2）。
export function fromStereoSource(source,blockFrames,options) {
  if (!isStereoSource(source)) throw new Error('fromStereoSource 需要双声道素材。');
  return fromSource(source,blockFrames,options);
}

// 别名：打开容器并（可选）附上双声道原声；openSession 已按容器格式分派。
export const openStereoSession = openSession;
export const auditionStereo = audition;

export function audition(session,begin,end) {
  const { source, file } = session;
  if (file.format==='dab2' || file.channels===2) {
    const recovered=decodeStereo(file,begin,end);
    let original=null, quality=null;
    if (source) {
      const [sourceLeft, sourceRight] = stereoTracks(source);
      const originalLeft=sourceLeft.subarray(begin,end);
      const originalRight=sourceRight.subarray(begin,end);
      original={ left:originalLeft, right:originalRight, tracks:[originalLeft,originalRight] };
      quality=stereoMetrics(originalLeft,originalRight,recovered.left,recovered.right);
    }
    return { ...recovered, samples:recovered.left, original, quality };
  }

  const recovered=decode(file,begin,end);
  const original=session.source?.samples.subarray(begin,end);
  return { ...recovered, original, quality:original ? errorMetrics(original,recovered.samples) : null };
}
