// 有状态的制件台：只有制件成功才替换“上次已备好的附件”；
// 上限超限、素材不配套等失败都会保留上一件可下载、可装入的附件。

import { makeAttachment } from './attachment-make.js';

export function createAttachmentDesk() {
  let lastPrepared = null;
  return {
    prepare(input) {
      const prepared = makeAttachment(input);
      lastPrepared = prepared;
      return prepared;
    },
    get lastPrepared() {
      return lastPrepared;
    },
  };
}
