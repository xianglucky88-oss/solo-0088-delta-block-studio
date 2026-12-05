// 无符号 LEB128 变长整数，用于附件游程长度等紧凑字段。

export function encodeUvarint(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('变长整数必须是非负安全整数。');
  const bytes = [];
  let rest = value;
  do {
    let byte = rest & 0x7f;
    rest = Math.floor(rest / 128);
    if (rest > 0) byte |= 0x80;
    bytes.push(byte);
  } while (rest > 0);
  return Uint8Array.from(bytes);
}

export function decodeUvarint(bytes, offset) {
  let value = 0;
  let shift = 0;
  for (let index = offset; index < bytes.length; index++) {
    const byte = bytes[index];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, next: index + 1 };
    shift += 7;
    if (shift > 35) throw new Error('附件变长整数过长。');
  }
  throw new Error('附件变长整数被截断。');
}
