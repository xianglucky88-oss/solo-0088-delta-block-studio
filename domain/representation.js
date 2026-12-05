// 段内声道表示：0 = 左右直接表示（LR），1 = 中侧表示（M/S）。
// 标记随每个段写入容器，解码时按段选择逆变换；未知标记必须拒绝。
export const REP_LR = 'lr';
export const REP_MS = 'ms';
export const REP_AUTO = 'auto';

export const REP_TAGS = Object.freeze({ [REP_LR]: 0, [REP_MS]: 1 });
export const TAG_REP = Object.freeze({ 0: REP_LR, 1: REP_MS });

const LR_ALIASES = new Set(['lr', 'l/r', 'left-right', 'leftright', '0']);
const MS_ALIASES = new Set(['ms', 'm/s', 'mid-side', 'midside', '1']);
const AUTO_ALIASES = new Set(['auto', 'automatic', 'choose', 'selection', '']);

export function normalizeRepresentation(value) {
  if (value === undefined || value === null) return REP_AUTO;
  if (typeof value === 'number') {
    const mode = TAG_REP[value];
    if (!mode) throw new Error(`容器包含无法解码的声道表示标记（${value}）。`);
    return mode;
  }
  const text = String(value).trim().toLowerCase();
  if (AUTO_ALIASES.has(text)) return REP_AUTO;
  if (LR_ALIASES.has(text)) return REP_LR;
  if (MS_ALIASES.has(text)) return REP_MS;
  throw new Error(`无法识别的声道表示：${value}（只支持 lr 或 ms）。`);
}

export function representationTag(mode) {
  const normalized = normalizeRepresentation(mode);
  if (normalized === REP_AUTO) throw new Error('写入容器前必须把自动选择落实为 lr 或 ms 段标记。');
  return REP_TAGS[normalized];
}

export function representationFromTag(tag) {
  const mode = TAG_REP[tag];
  if (!mode) throw new Error(`容器包含无法解码的声道表示标记（段标记 ${tag}）。`);
  return mode;
}

export function isStereoRepresentation(mode) {
  const normalized = normalizeRepresentation(mode);
  return normalized === REP_LR || normalized === REP_MS;
}
