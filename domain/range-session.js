import { errorMetrics } from './quality.js';
import { auditionRange } from './range-audition.js';
import { verifyRangeRecording } from './range-verify.js';

// 一次 DABX 交付的会话状态：
// - verifiedBlocks：实际读过且通过核对的音块（当前区间校验的累积证据）；
// - wholeReport：另做整条检查的结果，只有全部块通过才表示“整条录音已校验”；
// - lastAudition：上一次成功交出的样值，选区读到坏块时保持不被覆盖；
// - lastError：最近一次失败的精确定位信息。
export class RangeSession {
  constructor(delivery, source = null) {
    this.delivery = delivery;
    this.source = source; // 可选的同时间轴原声参考（合成样例/自行导出再打开时可为空）
    this.verifiedBlocks = new Set();
    this.wholeReport = null;
    this.lastAudition = null;
    this.lastError = null;
  }

  get wholeVerified() {
    return this.wholeReport?.ok === true;
  }

  get verifiedCount() {
    return this.verifiedBlocks.size;
  }

  async audition(begin, end) {
    try {
      const recovered = await auditionRange(this.delivery, begin, end);
      for (const index of recovered.blockIndexes) this.verifiedBlocks.add(index);
      const original = this.source?.samples.subarray(begin, end) ?? null;
      const quality = original ? errorMetrics(original, recovered.samples) : null;
      const result = { ...recovered, original, quality };
      // 只有全部块核对并解码成功才替换上次已证实的试听。
      this.lastAudition = result;
      this.lastError = null;
      return result;
    } catch (error) {
      // 保留 lastAudition 不动，只记录本次失败的定位信息供界面呈现。
      this.lastError = error;
      throw error;
    }
  }

  async checkAll(onProgress) {
    const report = await verifyRangeRecording(this.delivery, { onProgress });
    this.wholeReport = report;
    for (const index of report.verified) this.verifiedBlocks.add(index);
    return report;
  }
}
