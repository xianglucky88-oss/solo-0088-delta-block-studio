import { interval } from './seek.js';
import { RangeBlockError, verifyRangeBlock, blockIntervalText } from './range-block.js';
import { decodeRangeBlock } from './range-decode.js';

// 按试听/导出区间读取 DABX：
// 1) 先做区间合法性校验；2) 只对相交索引记录发起字节范围读取；
// 3) 每块核对编码长度、校验和、帧范围绑定后才解码；任一块失败即拒绝交出样值。
export async function auditionRange(delivery, begin, end) {
  interval(delivery.frames, begin, end);
  const { blockFrames, records } = delivery;
  const first = Math.floor(begin / blockFrames);
  const last = Math.floor((end - 1) / blockFrames);
  const wanted = records.slice(first, last + 1);

  const parsed = [];
  const readRanges = [];
  for (const record of wanted) {
    let block;
    try {
      block = await delivery.source.read(record.offset, record.bytes);
    } catch (error) {
      throw new RangeBlockError('read', record,
        `${blockIntervalText(record)}的字节范围读取失败：${error.message}`);
    }
    // 核对不通过会抛出 RangeBlockError，此处不会产出任何样值。
    const state = verifyRangeBlock(block, record);
    parsed.push({ record, state });
    readRanges.push({ index: record.index, offset: record.offset, length: record.bytes });
  }

  const samples = new Float32Array(end - begin);
  for (const { record, state } of parsed) decodeRangeBlock(state, record, begin, end, samples);
  const readBytes = readRanges.reduce((total, range) => total + range.length, 0);
  return { begin, end, samples, blocks: wanted.length, blockIndexes: wanted.map(record => record.index), readRanges, readBytes };
}
