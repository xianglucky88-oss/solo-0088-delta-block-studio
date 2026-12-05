import { existsSync, openSync, closeSync, readSync, writeSync, fstatSync, ftruncateSync, fsyncSync } from 'node:fs';

// 录音暂存件的本地文件存储，满足 domain/recorder.js 的存储接口。
export function openFileStore(path) {
  const fd=openSync(path,existsSync(path) ? 'r+' : 'w+');
  return {
    path,
    byteLength: () => fstatSync(fd).size,
    read(offset, length) {
      const out=Buffer.alloc(length);
      let done=0;
      while (done<length) {
        const got=readSync(fd,out,done,length-done,offset+done);
        if (!got) throw new Error('暂存件读取越界。');
        done+=got;
      }
      return new Uint8Array(out.buffer,out.byteOffset,length);
    },
    write(offset, bytes) {
      let done=0;
      while (done<bytes.length) done+=writeSync(fd,bytes,done,bytes.length-done,offset+done);
    },
    truncate(size) { ftruncateSync(fd,size); },
    sync() { fsyncSync(fd); },
    close() { closeSync(fd); },
  };
}
