export function payloadSize(frameCount) {
  return Math.ceil((frameCount-1)/2);
}

export function putCode(payload,index,code) {
  payload[index >> 1] |= code << (4*(index & 1));
}

export function getCode(payload,index) {
  return (payload[index >> 1] >> (4*(index & 1))) & 15;
}
