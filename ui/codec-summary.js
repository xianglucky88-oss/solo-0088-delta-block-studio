import { byId } from './dom.js';
import { bitBudget } from '../domain/bit-budget.js';

export function summary(file, result) {
  const budget=bitBudget(file);
  let formatNote='';
  if (budget.format===2 && Array.isArray(budget.precisionWidths)) {
    const counts=new Map();
    for (const width of budget.precisionWidths) counts.set(width, (counts.get(width) ?? 0)+1);
    formatNote=` · DAB2 可变精度（${[...counts.entries()].map(([width,count])=>`${width}位×${count}`).join('，')}）`;
  } else {
    formatNote=' · DAB1 固定四位';
  }
  byId('budget').textContent=`${file.frames} 帧 · ${budget.blocks} 块 · ${budget.bytes} 字节 · ${budget.bitsPerFrame.toFixed(2)} 位/帧 · ${budget.ratio.toFixed(2)} 倍压缩${formatNote}`;
  const metrics=result.quality;
  byId('quality').textContent=metrics ? `所选区间 RMS 误差 ${metrics.rms.toFixed(5)} · 峰值误差 ${metrics.peak.toFixed(5)}${metrics.snr===null?'':` · 信噪比 ${metrics.snr.toFixed(1)} dB`}` : '该压缩文件未附原声，当前展示重构波形。';
  byId('decoded').textContent=`解码 ${result.samples.length} 帧，读取 ${result.blocks} 个独立块。`;
}
