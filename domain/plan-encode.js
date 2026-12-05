import { indexBlocksModes, blockCount } from './block-layout.js';
import { validMeta, writeHeaderV2 } from './file-header.js';
import { precisionAt, normalizeLadder } from './precision.js';
import { encodeBlockAt } from './block-codec.js';

// Encode `source` with one precision level per geometric block.
// `modes` is an array of ladder level indices, length blockCount(frames).
// The DAB2 header stores each block's code width (self-describing); the
// returned ArrayBuffer is the complete deliverable: 16-byte base header +
// one width byte per block + every block (6-byte overhead and the actual
// short last-block payload).  Its byteLength is the exact total counted
// against the budget (header, table, block overhead and last block included).
export function encodePlan(source, blockFrames, modes, precisions) {
  const ladder = normalizeLadder(precisions);
  const { rate, samples } = source;
  validMeta(rate, samples.length, blockFrames);
  const expected = blockCount(samples.length, blockFrames);
  if (!Array.isArray(modes) || modes.length !== expected) {
    throw new Error(`精度组合必须包含 ${expected} 个音块的级别。`);
  }
  const selected = modes.map(mode => precisionAt(mode, ladder));
  const widths = selected.map(p => p.bits);
  const headerSize = 16 + expected; // base header + one width byte per block
  const { index, size } = indexBlocksModes(
    samples.length, blockFrames, headerSize, widths, width => width,
  );
  const buffer = new ArrayBuffer(size);
  writeHeaderV2(buffer, rate, samples.length, blockFrames, widths);
  index.forEach((record, block) => {
    const input = samples.subarray(record.start, record.start + record.count);
    // `modes[block]` is the index into the supplied ladder (not the
    // precision's canonical level id).
    encodeBlockAt(input, new Uint8Array(buffer, record.offset, record.bytes), modes[block], ladder);
  });
  return { buffer, index, headerSize, widths, modes };
}
