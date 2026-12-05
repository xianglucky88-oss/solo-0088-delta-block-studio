import { headerBytes } from './file-header.js';

// 剪接交付件的显式块索引表，紧跟 16 字节文件头：
//   u32le blockCount
//   每条记录 12 字节：u32le start（成品帧轴起点）、u16le count（块帧数）、
//                    u32le offset（块在文件中的字节偏移）、u16le bytes（块字节数）
// 索引记录与实际音块一一对应，使块起点不必落在统一 blockFrames 网格上。
export const indexRecordBytes=12;

export function indexTableSize(blockCount) {
  return 4 + blockCount*indexRecordBytes;
}

export function indexSectionOffset() {
  return headerBytes;
}

export function readIndexTable(buffer) {
  if (buffer.byteLength<headerBytes+4) throw new Error('剪接索引表缺失。');
  const view=new DataView(buffer,headerBytes);
  const blockCount=view.getUint32(0,true);
  if (!Number.isSafeInteger(blockCount) || blockCount<1) throw new Error('剪接索引的块数无效。');
  const tableBytes=indexTableSize(blockCount);
  if (headerBytes+tableBytes>buffer.byteLength) throw new Error('剪接索引表长度越界。');
  const index=[];
  let at=4;
  for (let i=0;i<blockCount;i++) {
    const start=view.getUint32(at,true); at+=4;
    const count=view.getUint16(at,true); at+=2;
    const offset=view.getUint32(at,true); at+=4;
    const bytes=view.getUint16(at,true); at+=2;
    index.push({ start,count,offset,bytes });
  }
  return { index,tableBytes };
}

export function writeIndexTable(buffer,records) {
  const view=new DataView(buffer,headerBytes);
  view.setUint32(0,records.length,true);
  let at=4;
  for (const record of records) {
    view.setUint32(at,record.start,true); at+=4;
    view.setUint16(at,record.count,true); at+=2;
    view.setUint32(at,record.offset,true); at+=4;
    view.setUint16(at,record.bytes,true); at+=2;
  }
}
