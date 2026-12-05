export function payloadSize(frameCount) {
  return Math.ceil((frameCount - 1) / 2);
}

export function putCode(payload,index,code) {
  payload[index >> 1] |= code << (4*(index & 1));
}

export function getCode(payload,index) {
  return (payload[index >> 1] >> (4*(index & 1))) & 15;
}

// Width-aware bit packing. Code index `index` occupies `bits` consecutive
// little-endian bits starting at bit offset `index * bits`; codes may cross
// byte boundaries (used by the optional 6-bit precision level).
export function packBits(payload, bitOffset, code, bits) {
  for (let b = 0; b < bits; b++) {
    const position = bitOffset + b;
    const byte = position >> 3;
    const shift = position & 7;
    if ((code >> b) & 1) payload[byte] |= 1 << shift;
    else payload[byte] &= ~(1 << shift);
  }
}

export function unpackBits(payload, bitOffset, bits) {
  let code = 0;
  for (let b = 0; b < bits; b++) {
    const position = bitOffset + b;
    code |= ((payload[position >> 3] >> (position & 7)) & 1) << b;
  }
  return code;
}

export function putCodeWidth(payload, index, code, bits) {
  if (bits === 4) putCode(payload, index, code);
  else packBits(payload, index * bits, code, bits);
}

export function getCodeWidth(payload, index, bits) {
  if (bits === 4) return getCode(payload, index);
  return unpackBits(payload, index * bits, bits);
}

// Number of payload bytes needed for `frameCount - 1` codes of `bits` width.
export function payloadSizeFor(frameCount, bits) {
  return Math.ceil(((frameCount - 1) * bits) / 8);
}
