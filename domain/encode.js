import { indexBlocks } from './block-layout.js';
import { headerBytes, validMeta, writeHeader } from './file-header.js';
import { encodeBlock } from './encode-block.js';
import { encodeStereo } from './stereo-encode.js';
import { isStereoSource } from './stereo-source.js';

export function encode(source, blockFrames, options) {
  if (isStereoSource(source)) return encodeStereo(source, blockFrames, options);
  const { rate, samples } = source;
  validMeta(rate,samples.length,blockFrames);
  const { index, size }=indexBlocks(samples.length,blockFrames,headerBytes);
  const buffer=new ArrayBuffer(size);
  writeHeader(buffer,rate,samples.length,blockFrames);
  for (const record of index) {
    const input=samples.subarray(record.start,record.start+record.count);
    encodeBlock(input,new Uint8Array(buffer,record.offset,record.bytes));
  }
  return buffer;
}
