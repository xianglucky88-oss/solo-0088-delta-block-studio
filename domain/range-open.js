import { readRangeHeader, parseRangeIndex } from './range-format.js';

// 打开 DABX 交付：只读取 32 字节封装头与索引段，不读取任何音块数据。
// 返回的 delivery 携带已核对的元数据与索引记录，供按区间按需读取。
export async function openRangeDelivery(source) {
  if (!source || typeof source.read !== 'function' || !Number.isInteger(source.size)) {
    throw new Error('DABX 打开需要提供可按字节范围读取的交付源。');
  }
  const headerBytes = await source.read(0, 32);
  const header = readRangeHeader(headerBytes);
  const indexBytes = await source.read(header.indexOffset, header.indexLength);
  const records = parseRangeIndex(indexBytes, header, source.size);
  return { ...header, records, source };
}
