import { byId } from './dom.js';
import { bitBudget } from '../domain/bit-budget.js';
import { rangeBudget } from '../domain/range-format.js';

export function summary(file, result) {
  const budget = file.buffer ? bitBudget(file) : rangeBudget(file);
  byId('budget').textContent = `${file.frames} 帧 · ${budget.blocks} 块 · ${budget.bytes} 字节 · ${budget.bitsPerFrame.toFixed(2)} 位/帧 · ${budget.ratio.toFixed(2)} 倍压缩`;
  const metrics = result.quality;
  byId('quality').textContent = metrics ? `所选区间 RMS 误差 ${metrics.rms.toFixed(5)} · 峰值误差 ${metrics.peak.toFixed(5)}${metrics.snr===null?'':` · 信噪比 ${metrics.snr.toFixed(1)} dB`}` : '该压缩文件未附原声，当前展示重构波形。';
  const rangeNote = result.readBytes != null ? `（字节范围读取 ${result.readRanges.length} 段 / ${result.readBytes} 字节）` : '';
  byId('decoded').textContent = `解码 ${result.samples.length} 帧，读取 ${result.blocks} 个独立块。${rangeNote}`;
}
