// 立体声表示变换的统一入口（别名聚合），便于按领域名称引用。
export {
  PCM16_MIN,
  PCM16_MAX,
  WIDE_SIDE_MAX,
  WIDE_MID_MIN,
  WIDE_MID_MAX,
  wideMidSideFrame,
  wideLeftRightFrame,
  haarMidSideFrame,
  haarLeftRightFrame,
  wideMidSide,
  wideLeftRight,
  haarMidSide,
  haarLeftRight,
  encodeComponents,
  decodeComponents,
  floatMidSide,
  floatLeftRight,
  hasWideAntiPhasePeak,
} from './mid-side.js';

export {
  REP_LR,
  REP_MS,
  REP_AUTO,
  REP_TAGS,
  TAG_REP,
  normalizeRepresentation,
  representationTag,
  representationFromTag,
  isStereoRepresentation,
} from './representation.js';

import { haarMidSide, haarLeftRight, wideMidSide, wideLeftRight } from './mid-side.js';

// 常见命名别名：midSide / msTransform / toMs / fromMs。
export const midSide = haarMidSide;
export const msTransform = haarMidSide;
export const toMidSide = haarMidSide;
export const toMs = haarMidSide;
export const sideMidTransform = wideMidSide;
export const midSideWide = wideMidSide;
export const fromMidSide = haarLeftRight;
export const toLeftRight = haarLeftRight;
export const fromMs = haarLeftRight;
export const wideToLeftRight = wideLeftRight;
