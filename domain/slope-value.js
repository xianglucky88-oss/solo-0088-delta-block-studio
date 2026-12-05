// 斜坡斜率的 10 位紧凑编码：1 位符号 + 3 位指数 + 6 位尾数。
// 值 = 符号 * 尾数 * 2^指数；|斜率|<=63 时无损，最大可表示到 63*128=8064，
// 大幅斜率的余量由四位残差码吸收。这样斜率与模式位、步长索引共同装入
// 块内原有的 16 位参数字，块字节数与旧布局完全一致。
const mantissaBits = 6;
const mantissaMax = (1 << mantissaBits) - 1; // 63
const exponentMax = 7;

export function encodeSlopeValue(slope) {
  const sign = slope < 0 ? 1 : 0;
  let magnitude = Math.min(8064, Math.abs(Math.trunc(slope)));
  let exponent = 0;
  let mantissa = magnitude;
  while (mantissa > mantissaMax && exponent < exponentMax) {
    exponent += 1;
    mantissa = Math.round(magnitude / (1 << exponent));
  }
  mantissa = Math.min(mantissaMax, mantissa);
  return (sign << 9) | (exponent << mantissaBits) | mantissa;
}

export function decodeSlopeValue(bits10) {
  const sign = (bits10 >> 9) & 1;
  const exponent = (bits10 >> mantissaBits) & 7;
  const mantissa = bits10 & mantissaMax;
  return (sign ? -1 : 1) * mantissa * (1 << exponent);
}
