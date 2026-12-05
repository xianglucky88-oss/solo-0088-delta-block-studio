import { byId } from './dom.js';
import { bitBudget } from '../domain/bit-budget.js';

export function modeSummary(file) {
  if (file.format !== 'dab2' || file.channels !== 2) return 'DAB1 单声道容器：每个音块按原声道读取。';
  const counts = { lr: 0, ms: 0 };
  for (const segment of file.index) counts[segment.mode] = (counts[segment.mode] ?? 0) + 1;
  return `DAB2 双声道容器：${file.index.length} 个段配对块 · 左右 L/R 表示 ${counts.lr} 段 · 中侧 M/S 表示 ${counts.ms} 段（段内换表示不改样帧时间）。`;
}

function qualityText(quality) {
  if (!quality) return '该压缩文件未附原声，当前展示重构波形。';
  if (quality.left && quality.right) {
    return `所选区间误差 — 左 RMS ${quality.left.rms.toFixed(5)} / 峰值 ${quality.left.peak.toFixed(5)}；右 RMS ${quality.right.rms.toFixed(5)} / 峰值 ${quality.right.peak.toFixed(5)}；合计 RMS ${quality.rms.toFixed(5)}` +
      (quality.snr === null ? '' : ` · 信噪比 ${quality.snr.toFixed(1)} dB`);
  }
  return `所选区间 RMS 误差 ${quality.rms.toFixed(5)} · 峰值误差 ${quality.peak.toFixed(5)}${quality.snr === null ? '' : ` · 信噪比 ${quality.snr.toFixed(1)} dB`}`;
}

export function summary(file, result) {
  const budget=bitBudget(file);
  const perFrame = budget.channels === 2
    ? `${budget.bitsPerSample.toFixed(2)} 位/声道帧（${budget.bitsPerFrame.toFixed(2)} 位/帧）`
    : `${budget.bitsPerFrame.toFixed(2)} 位/帧`;
  const blockText = file.format === 'dab2'
    ? `${budget.segments} 个段 / ${budget.blocks} 个配对组件块`
    : `${budget.blocks} 个块`;
  byId('budget').textContent=`${file.frames} 帧 · ${blockText} · ${budget.bytes} 字节 · ${perFrame} · ${budget.ratio.toFixed(2)} 倍压缩`;
  byId('modes').textContent=modeSummary(file);
  byId('quality').textContent=qualityText(result.quality);
  const channelText = result.left && result.right ? '左右两声道' : '单声道';
  byId('decoded').textContent=`解码 ${result.samples?.length ?? result.left?.length} 帧（${channelText}），读取 ${result.blocks} 个独立${file.format==='dab2'?'组件块':'块'}。`;
}
