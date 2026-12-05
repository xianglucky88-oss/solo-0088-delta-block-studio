// 附件内容指纹：对整份 DAB 字节做 FNV-1a，绑定“这份 DAB 的实际内容”。
// 同一采样率、帧数、块长但内容不同的 DAB 会得到不同指纹。

export function fnv1a32(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

export function fnv1a64(bytes) {
  let hash = FNV64_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV64_PRIME) & MASK64;
  }
  return hash;
}

export function hex64(value) {
  return value.toString(16).padStart(16, '0');
}
