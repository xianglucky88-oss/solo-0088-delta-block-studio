// 斜坡预测模式的固定量化步长表，共 28 档，索引 5 位即可寻址。
// 相邻步长按等比增长，严格递增并覆盖 1 到 8192。
export const slopeStepCount = 28;
const growth = 8192 ** (1 / (slopeStepCount - 1));
const table = [1];
for (let index = 1; index < slopeStepCount; index += 1) {
  table.push(Math.max(table[index - 1] + 1, Math.round(growth ** index)));
}
table[slopeStepCount - 1] = 8192;

export const slopeSteps = Object.freeze(table);

export function validSlopeStepIndex(index) {
  return Number.isInteger(index) && index >= 0 && index < slopeSteps.length;
}

export function slopeStepAt(index) {
  if (!validSlopeStepIndex(index)) throw new Error('斜坡步长索引越界。');
  return slopeSteps[index];
}
