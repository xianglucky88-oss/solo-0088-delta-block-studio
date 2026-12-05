// 有状态剪接会话入口：与 domain/session.js 的“显式状态传递”风格对应。
export {
  StitchEditor as StitchSession,
  stitch as openStitchSession,
  createStitchEditor as createStitchSession,
  createStitch,
  planStitch,
  renderStitch,
  normalizePieces,
} from './stitch.js';
