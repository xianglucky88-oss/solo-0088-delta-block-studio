import { RangeBlockError, verifyRangeBlock } from './range-block.js';

// 另做一次整条检查：经字节范围逐块读取并执行与试听相同的三道核对。
// 坏块收集为失败报告而不是中断，以便一次列出全部问题区间；读取/核对之外的异常也归入该块。
export async function verifyRangeRecording(delivery, options = {}) {
  const failures = [];
  const verified = [];
  const total = delivery.records.length;
  for (const record of delivery.records) {
    let ok = false;
    let reason = 'unknown';
    let message = '';
    try {
      const block = await delivery.source.read(record.offset, record.bytes);
      verifyRangeBlock(block, record);
      ok = true;
      verified.push(record.index);
    } catch (error) {
      if (error instanceof RangeBlockError) {
        reason = error.reason;
        message = error.message;
      } else {
        reason = 'read';
        message = error.message;
      }
      failures.push({
        index: record.index,
        start: record.start,
        count: record.count,
        end: record.start + record.count,
        offset: record.offset,
        reason,
        message,
      });
    }
    options.onProgress?.({ index: record.index, total, ok, record, reason });
  }
  return { total, verifiedCount: verified.length, verified, failures, ok: failures.length === 0 };
}
