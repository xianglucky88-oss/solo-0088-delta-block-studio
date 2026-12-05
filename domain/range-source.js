// 字节范围读取源抽象：打开方只依赖 read(offset, length) 与 size。
// 内存源带读取台账，便于演示/测试证明“只读覆盖音块”；
// File 源使用 File.slice，对应浏览器对慢速存储上文件的字节范围读取。

export class RangeReadError extends Error {
  constructor(offset, length, size) {
    super(`字节范围读取越界：offset=${offset} length=${length}，文件长度 ${size}。`);
    this.name = 'RangeReadError';
    this.offset = offset;
    this.length = length;
    this.size = size;
  }
}

function recordRead(ledger, offset, length) {
  ledger.push({ offset, length });
}

export function memoryRangeSource(buffer, options = {}) {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const reads = [];
  const latency = Number(options.latency ?? 0);
  return {
    kind: 'memory',
    name: options.name ?? 'memory-dabx',
    size: data.byteLength,
    data,
    reads,
    async read(offset, length) {
      if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > data.byteLength) {
        throw new RangeReadError(offset, length, data.byteLength);
      }
      recordRead(reads, offset, length);
      if (latency > 0) await new Promise(resolve => setTimeout(resolve, latency));
      return data.subarray(offset, offset + length);
    },
  };
}

export function fileRangeSource(file) {
  const reads = [];
  return {
    kind: 'file',
    name: file.name,
    size: file.size,
    file,
    reads,
    async read(offset, length) {
      if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > file.size) {
        throw new RangeReadError(offset, length, file.size);
      }
      recordRead(reads, offset, length);
      const slice = file.slice(offset, offset + length);
      const buffer = await slice.arrayBuffer();
      return new Uint8Array(buffer);
    },
  };
}

export function readLedgerBytes(source) {
  return (source?.reads ?? []).reduce((total, entry) => total + entry.length, 0);
}
