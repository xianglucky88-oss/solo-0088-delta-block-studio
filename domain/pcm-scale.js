export function toPcm(value) {
  return Math.max(-32768, Math.min(32767, Math.round(value * 32768)));
}

export function fromPcm(value) {
  return value / 32768;
}
