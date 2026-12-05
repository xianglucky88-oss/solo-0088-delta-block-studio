// 双声道按段 LR/MS 压缩的统一领域入口。
// 业务模块也可以直接导入各自文件；此桶文件聚合常用 API 与命名别名。
export * from './representation.js';
export * from './mid-side.js';

export { stereoSource, isStereoSource, stereoTracks, stereoFrameCount } from './stereo-source.js';
export { audioSource } from './input-source.js';
export {
  indexStereoSegments,
  indexStereo,
  layoutStereoSegments,
  segmentBytes,
  componentBlockBytes,
  segmentTagBytes,
} from './stereo-layout.js';
export {
  encodeStereo,
  encodeDab2,
  encodeStereoContainer,
  toIntegerStereo,
  chooseSegmentMode,
  segmentChannelSse,
  resolveSegmentModes,
} from './stereo-encode.js';
export { openStereoBlocks, openStereo, readStereoContainer } from './stereo-open.js';
export {
  decodeStereo,
  decodeStereoRange,
  decodeChannel,
  decodeRightChannel,
  decodeLeftChannel,
  decodeRight,
  decodeLeft,
} from './stereo-decode.js';
export { fromStereoSource } from './session.js';
export { stereoMetrics } from './quality.js';
export { encodeComponentBlock, decodeComponentBlock } from './stereo-block.js';
export {
  readHeader,
  writeHeader,
  writeStereoHeader,
  readStereoHeader,
  headerBytes,
  monoMagic,
  stereoMagic,
} from './file-header.js';
