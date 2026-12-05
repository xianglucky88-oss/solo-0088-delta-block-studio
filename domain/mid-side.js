// 中侧（Mid/Side）变换。
//
// 原始 PCM 为 16 位整数：左右声道各在 [-32768, 32767]。反相高峰
// （L=32767, R=-32768）会让 L-R 达到 65535，任何把中间结果压回
// 单声道满幅（Int16 或 [-1,1] 浮点并裁剪）的实现都会削平该峰。
// 这里所有中间运算都在宽整数域（JS number / Int32，可容纳 ±65535
// 的和差）完成，变换本身覆盖整个 PCM 范围。
//
// 提供两种正变换：
//  - wide：M=L+R, S=L-R，宽域精确，逆变换对同源配对严格还原；
//  - haar：M=(L+R)>>1, S=(L-R)>>1 的取整 Haar，输出经证明仍落在
//    Int16 范围内，可直接复用原有单声道差分音块（种子为 Int16、
//    预测器在 Int16 内回绕），正变换不产生任何削顶。

export const PCM16_MIN = -32768;
export const PCM16_MAX = 32767;
export const WIDE_SIDE_MAX = 65535;
export const WIDE_MID_MIN = -65536;
export const WIDE_MID_MAX = 65534;

// ---------- 单帧宽域变换（精确代数形式） ----------

export function wideMidSideFrame(left, right) {
  return { mid: left + right, side: left - right };
}

export function wideLeftRightFrame(mid, side) {
  // 对真正由同一对 L/R 算出的 M/S，(M+S) 与 (M-S) 均为偶数。
  return { left: (mid + side) / 2, right: (mid - side) / 2 };
}

// ---------- 单帧取整 Haar（组件保持 Int16 范围，无裁剪） ----------

export function haarMidSideFrame(left, right) {
  // 算术右移等价于向负无穷取整除以 2；和差绝对值 <= 65536，Int32 安全。
  return { mid: (left + right) >> 1, side: (left - right) >> 1 };
}

export function haarLeftRightFrame(mid, side) {
  // 对 Haar 正变换的结果：right 恒等于原 R；left 至多差 1 个 PCM 量化级。
  return { left: mid + side, right: mid - side };
}

// ---------- 数组形式（整数 PCM 轨） ----------

export function wideMidSide(left, right) {
  const length = Math.min(left.length, right.length);
  const mid = new Int32Array(length);
  const side = new Int32Array(length);
  for (let i = 0; i < length; i++) {
    mid[i] = left[i] + right[i];
    side[i] = left[i] - right[i];
  }
  return { mid, side };
}

export function wideLeftRight(mid, side) {
  const length = Math.min(mid.length, side.length);
  const left = new Int32Array(length);
  const right = new Int32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = Math.round((mid[i] + side[i]) / 2);
    right[i] = Math.round((mid[i] - side[i]) / 2);
  }
  return { left, right };
}

export function haarMidSide(left, right) {
  const length = Math.min(left.length, right.length);
  const mid = new Int32Array(length);
  const side = new Int32Array(length);
  for (let i = 0; i < length; i++) {
    mid[i] = (left[i] + right[i]) >> 1;
    side[i] = (left[i] - right[i]) >> 1;
  }
  return { mid, side };
}

export function haarLeftRight(mid, side) {
  const length = Math.min(mid.length, side.length);
  const left = new Int32Array(length);
  const right = new Int32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = mid[i] + side[i];
    right[i] = mid[i] - side[i];
  }
  return { left, right };
}

// 按段表示选择正变换，返回两个待编码的整数组件轨（统一为 { a, b }：
// lr 时 a=左、b=右；ms 时 a=中、b=侧）。
export function encodeComponents(left, right, mode) {
  if (mode === 'lr') return { a: left, b: right };
  if (mode === 'ms') {
    const { mid, side } = haarMidSide(left, right);
    return { a: mid, b: side };
  }
  throw new Error(`未知的声道表示：${mode}`);
}

// 按段表示选择逆变换，返回整数左右轨（通道顺序永远对应原始 L/R）。
// 原始 Haar 逆变换在取整边界可能产生 ±1 级的 PCM16 越界值（例如
// L=-32768、R=32767 时左轨中间结果为 -32769）；这里在回到声道域时
// 收敛到合法 PCM16 范围。注意这是重建端的范围收敛，不是对中/侧
// 中间信号的削顶——正变换组件始终在宽域或 Int16 内完整保留。
export function decodeComponents(a, b, mode) {
  if (mode === 'lr') return { left: a, right: b };
  if (mode === 'ms') {
    const restored = haarLeftRight(a, b);
    const left = new Int32Array(restored.left.length);
    const right = new Int32Array(restored.right.length);
    for (let i = 0; i < left.length; i++) {
      left[i] = Math.max(PCM16_MIN, Math.min(PCM16_MAX, restored.left[i]));
      right[i] = Math.max(PCM16_MIN, Math.min(PCM16_MAX, restored.right[i]));
    }
    return { left, right };
  }
  throw new Error(`未知的声道表示：${mode}`);
}

// ---------- 归一化浮点轨的便捷变换（Float64 中间运算，不裁剪） ----------

export function floatMidSide(left, right) {
  const length = Math.min(left.length, right.length);
  const mid = new Float32Array(length);
  const side = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    mid[i] = (left[i] + right[i]) * 0.5;
    side[i] = (left[i] - right[i]) * 0.5;
  }
  return { mid, side };
}

export function floatLeftRight(mid, side) {
  const length = Math.min(mid.length, side.length);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    left[i] = mid[i] + side[i];
    right[i] = mid[i] - side[i];
  }
  return { left, right };
}

// 检查一对 Int16 整数轨是否覆盖满幅反相极端组合（供测试/诊断使用）。
export function hasWideAntiPhasePeak(left, right) {
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (Math.abs(left[i] - right[i]) >= WIDE_SIDE_MAX - 1) return true;
  }
  return false;
}

// 常见命名别名，便于按不同领域措辞引用同一套范围安全变换。
export const midSideEncode = haarMidSide;
export const midSideDecode = haarLeftRight;
export const encodeMidSide = haarMidSide;
export const decodeMidSide = haarLeftRight;
export const msEncode = haarMidSide;
export const msDecode = haarLeftRight;
export const toMidSideTracks = floatMidSide;
export const fromMidSideTracks = floatLeftRight;
