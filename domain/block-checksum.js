export function checksum(bytes) {
  let sum=0, weighted=0;
  for (const byte of bytes) {
    sum=(sum+byte)%255;
    weighted=(weighted+sum)%255;
  }
  return weighted << 8 | sum;
}
