import { byId, node } from './dom.js';
import { notice } from './notice.js';
import { optimizeDelivery } from '../domain/delivery.js';
import { detectTransients } from '../domain/transient-detect.js';

function numberInput(field, value, placeholder, step = 'any') {
  const input = document.createElement('input');
  input.type = 'number';
  input.dataset.field = field;
  input.placeholder = placeholder;
  input.step = step;
  if (value !== undefined && value !== null && value !== '') input.value = value;
  return input;
}

function buildMarkerRow(marker = {}) {
  const row = document.createElement('div');
  row.className = 'marker-row';
  row.append(
    numberInput('start', marker.start, '瞬态起始帧', '1'),
    document.createTextNode('–'),
    numberInput('end', marker.end, '结束帧(不含)', '1'),
    numberInput('maxError', marker.maxError ?? 0.01, '最大样值误差', 'any'),
  );
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = '删除';
  remove.className = 'row-remove';
  remove.onclick = () => row.remove();
  row.append(remove);
  return row;
}

function readMarkerRows(rowsEl) {
  const rows = [...rowsEl.querySelectorAll('.marker-row')];
  return rows.map((row, index) => {
    const read = field => {
      const input = row.querySelector(`input[data-field="${field}"]`);
      return input ? input.valueAsNumber : NaN;
    };
    const start = read('start');
    const end = read('end');
    const maxError = read('maxError');
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start) {
      throw new Error(`第 ${index + 1} 个瞬态区的起止帧无效（需要 0 ≤ 起始 < 结束）。`);
    }
    if (!Number.isFinite(maxError) || maxError < 0) {
      throw new Error(`第 ${index + 1} 个瞬态区的最大样值误差必须是非负数。`);
    }
    return { start, end, maxError };
  });
}

function clearChildren(element) {
  while (element.firstChild) element.removeChild(element.firstChild);
}

function renderSuccess(result, summaryEl, detailEl) {
  const upgraded = result.blocks.filter(b => b.mode > 0);
  const distribution = new Map();
  for (const block of result.blocks) distribution.set(block.label, (distribution.get(block.label) ?? 0) + 1);
  clearChildren(summaryEl);
  summaryEl.appendChild(node('strong', `已交付 DAB2 可变精度文件：${result.bytes} / ${result.budget} 字节，余量 ${result.slack} 字节。`));
  summaryEl.appendChild(document.createTextNode(
    `整条录音实际解码总平方误差 ${result.measuredSse.toExponential(4)}（RMSE ${result.rmse.toFixed(6)}）；`
    + `精度分布：${[...distribution.entries()].map(([label, count]) => `${label}×${count}`).join('，')}。`,
  ));

  clearChildren(detailEl);
  const markerBox = node('div', '', { className: 'plan-markers' });
  for (const marker of result.markerChecks) {
    const line = node('p', '');
    const title = node('strong', `${marker.label} [${marker.start}, ${marker.end})：`);
    line.append(title, document.createTextNode(
      `上限 ${marker.maxError}${marker.unit === 'pcm' ? ' PCM 级' : ''}，实测峰值 ${marker.observed.toFixed(6)}，`
      + (marker.ok ? '达标 ✓' : '未达标 ✗')
      + `；涉及音块起始帧 ${marker.hits.map(h => h.block).join('、')}。`,
    ));
    markerBox.appendChild(line);
  }
  detailEl.appendChild(markerBox);

  if (upgraded.length) {
    const table = node('table', '', { className: 'plan-table' });
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    for (const text of ['音块', '起始帧', '帧数', '精度', '字节', '块平方误差']) headerRow.appendChild(node('th', text));
    thead.appendChild(headerRow);
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    for (const block of upgraded) {
      const tr = document.createElement('tr');
      for (const value of [
        `#${block.index}`, block.start, block.count, `${block.label}（${block.bits} 位）`,
        block.bytes, block.sse.toExponential(3),
      ]) tr.appendChild(node('td', String(value)));
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    detailEl.appendChild(table);
  }
}

function renderFailure(result, summaryEl, detailEl) {
  clearChildren(summaryEl);
  summaryEl.appendChild(node('strong', result.reason, { className: 'failure-title' }));
  clearChildren(detailEl);
  const box = node('div', '', { className: 'failure-box' });
  if (result.status === 'transient-unreachable') {
    box.appendChild(node('p', '即使所有音块都使用最高精度，下列瞬态样值仍超出误差上限：'));
    const list = document.createElement('ul');
    for (const item of result.unreachable ?? []) {
      list.appendChild(node('li',
        `${item.marker.label} [${item.marker.start}, ${item.marker.end}) 块 #${item.block.index}（起始帧 ${item.block.start}）：`
        + `最好实测峰值 ${item.bestObserved.toFixed(6)}（${item.bestBits} 位）> 上限 ${item.marker.maxError}。`));
    }
    box.appendChild(list);
  } else if (result.status === 'budget-exceeded') {
    box.appendChild(node('p',
      `满足瞬态要求的最小可行组合需要 ${result.minRequiredBytes} 字节（文件头、精度表、块开销与末块均计入），`
      + `而上限为 ${result.budget} 字节，缺口 ${result.shortfall} 字节。`));
  } else {
    box.appendChild(node('p', result.reason ?? '优化未能完成。'));
  }
  if (result.keptPrevious) {
    box.appendChild(node('p', `上一份有效交付件（${result.previousBytes} 字节）保持不变，仍可试听与导出。`));
  }
  detailEl.appendChild(box);
}

export function attachBudgetPanel({ getSession, getBlockFrames, applySession }) {
  const rowsEl = byId('transient-rows');
  const summaryEl = byId('plan-summary');
  const detailEl = byId('plan-detail');
  const capEl = byId('cap-bytes');

  byId('add-transient').onclick = () => rowsEl.appendChild(buildMarkerRow());
  byId('fill-budget').onclick = () => {
    const session = getSession();
    if (session) capEl.value = session.file.buffer.byteLength;
  };
  byId('detect-transients').onclick = () => {
    const session = getSession();
    if (!session?.source) {
      notice('自动标出瞬态需要带原声的素材（导入 WAV 或使用合成试听带）。', true);
      return;
    }
    const regions = detectTransients(session.source.samples);
    clearChildren(rowsEl);
    if (!regions.length) {
      rowsEl.appendChild(buildMarkerRow());
      notice('未检测到明显瞬态，可手工添加瞬态区。');
      return;
    }
    for (const region of regions.slice(0, 12)) {
      rowsEl.appendChild(buildMarkerRow({ start: region.start, end: region.end, maxError: 0.02 }));
    }
    notice(`自动标出 ${regions.length} 处候选瞬态（峰值最高 ${Math.max(...regions.map(r => r.peak)).toFixed(3)}），请核对区间与误差上限。`);
  };
  byId('optimize').onclick = () => {
    try {
      const session = getSession();
      if (!session?.source) throw new Error('请先导入单声道 WAV 或打开合成试听带（精度优化需要原声参考）。');
      const budget = Number(capEl.value);
      if (!Number.isInteger(budget) || budget <= 0) throw new Error('请填写正整数的成品总字节上限。');
      const transients = readMarkerRows(rowsEl);
      const result = optimizeDelivery({
        source: session.source,
        blockFrames: getBlockFrames(),
        budget,
        transients,
        previous: session.file.buffer,
      });
      if (!result.ok) {
        renderFailure(result, summaryEl, detailEl);
        notice(`${result.reason} 已保留上一份有效交付件。`, true);
        return;
      }
      renderSuccess(result, summaryEl, detailEl);
      applySession({ source: session.source, file: result.file },
        `预算优化交付件 · ${result.bytes} 字节 · SSE ${result.measuredSse.toExponential(2)}`);
      notice(`已按最小总平方误差选定精度组合：${result.bytes}/${budget} 字节，${result.markers.length} 个瞬态区全部达标。`);
    } catch (error) {
      notice(error.message, true);
    }
  };

  rowsEl.appendChild(buildMarkerRow({ maxError: 0.01 }));
  return { addRow: marker => rowsEl.appendChild(buildMarkerRow(marker)) };
}
