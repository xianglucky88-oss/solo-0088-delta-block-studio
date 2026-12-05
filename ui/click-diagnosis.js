import { byId } from './dom.js';
import { reportFailure } from './notice.js';
import { createSelectionStrip } from './click-strip.js';
import {
  DEFAULT_MIN_CHANGE,
  analyzeSession,
  scanDiagnosis,
  scopeSelection,
  pairContext,
} from '../domain/junction-diagnosis.js';

const VERDICT_LABELS = {
  'restart-click': '归因 · 块界预测器重启',
  'source-change': '排除 · 原声自身突变',
  'intra-block-jump': '块内大跳变 · 非接头',
  quiet: '未达报告量',
};

const AUDIT_TRACKS = [
  { key: 'comp', label: '压', title: '试听该对附近的实际压缩' },
  { key: 'original', label: '原', title: '试听该对附近的原声' },
  { key: 'control', label: '照', title: '试听该对附近的同源连续对照' },
];

// 长素材可能有成千上万个块界；表格只渲染帧序前若干行，计数与结论始终完整。
const MAX_TABLE_ROWS = 200;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createClickDiagnosis({ player, requestRange } = {}) {
  const thresholdInput = byId('click-threshold');
  const statusEl = byId('click-status');
  const bodyEl = byId('click-rows');
  const playCompButton = byId('click-play-comp');
  const playOriginalButton = byId('click-play-original');
  const playControlButton = byId('click-play-control');
  const pairFileInput = byId('click-pair-file');

  let session = null;
  let analysis = null;
  let report = null;
  let scope = null;
  let selection = { begin: 0, end: 0 };

  const strip = createSelectionStrip(byId('click-strip'), {
    onCommit: ({ begin, end }) => requestRange?.(begin, end),
  });

  function currentThreshold() {
    const value = Number(thresholdInput.value);
    return Number.isFinite(value) && value >= 1 ? Math.floor(value) : DEFAULT_MIN_CHANGE;
  }

  function rescan() {
    if (!analysis?.available) {
      report = analysis;
      return;
    }
    report = scanDiagnosis(analysis, currentThreshold());
    scope = scopeSelection(report, selection.begin, selection.end);
  }

  function deltaCell(pair, threshold) {
    const cell = element('td', 'num');
    const strong = element('strong', pair.delta >= threshold ? 'delta-big' : '');
    strong.textContent = String(pair.delta);
    cell.appendChild(strong);
    const endpoints = element('span', 'dim', ` ${pair.left}→${pair.right}`);
    cell.appendChild(endpoints);
    return cell;
  }

  function verdictCell(evidence) {
    const cell = element('td', 'verdict-cell');
    const badge = element('span', `badge badge-${evidence.verdict}`, VERDICT_LABELS[evidence.verdict] ?? evidence.verdict);
    cell.appendChild(badge);
    const reason = element('div', 'reason');
    if (evidence.verdict === 'restart-click') {
      reason.textContent = `压缩跳变 ${evidence.compressed.delta} ≥ ${evidence.threshold}，同一对原声只有 ${evidence.original.delta}；连续对照为 ${evidence.control.delta}（${evidence.controlBelowThreshold ? '低于阈值，该处咔声明显减弱/消失' : '仍有跳变，请听对照'}）。新块第 ${evidence.boundaryStart} 帧以独立种子重新起步。`;
    } else if (evidence.verdict === 'source-change') {
      reason.textContent = `原声在同一对已有 ${evidence.original.delta} 的突变（≥ ${evidence.threshold}），可对照试听，但不能归为分块重启造成的咔声。`;
    } else if (evidence.verdict === 'intra-block-jump') {
      reason.textContent = `压缩大跳变不在块界（阈值 ${evidence.threshold}），属于块内编码或原瞬态，不是接头重启证据。`;
    } else {
      reason.textContent = `压缩跳变 ${evidence.compressed.delta}，低于最小可报告变化量 ${evidence.threshold}。`;
    }
    cell.appendChild(reason);
    return cell;
  }

  function auditCell(evidence) {
    const cell = element('td', 'audit-cell');
    for (const track of AUDIT_TRACKS) {
      const button = element('button', 'mini-btn', track.label);
      button.type = 'button';
      button.title = `${track.title}（第 ${evidence.i}→${evidence.j} 帧附近，三轨同段）`;
      button.dataset.auditTrack = track.key;
      button.dataset.pair = String(evidence.i);
      button.disabled = track.key !== 'comp' && !analysis.available;
      cell.appendChild(button);
    }
    return cell;
  }

  function renderTable() {
    bodyEl.replaceChildren();
    if (!analysis) return;

    if (!analysis.available) {
      const row = element('tr');
      const cell = element('td', 'empty-state', '未导入原声：无法生成三轨对照与归因表；上方“试听实际压缩”仍可播放当前压缩件选区。');
      cell.colSpan = 7;
      row.appendChild(cell);
      bodyEl.appendChild(row);
      return;
    }

    if (scope.status === 'insufficient' || scope.boundaryRows.length === 0) {
      const row = element('tr');
      const cell = element('td', 'empty-state');
      cell.colSpan = 7;
      cell.textContent = scope.status === 'insufficient'
        ? `选区 [${scope.begin}, ${scope.end}) 只包含 ${scope.frameCount} 个样帧，没有相邻样帧对，证据不足。`
        : `选区 [${scope.begin}, ${scope.end}) 内没有压缩块界（块界对是接头诊断的核对单位）。`;
      row.appendChild(cell);
      bodyEl.appendChild(row);
      return;
    }

    const boundaryRows = scope.boundaryRows;
    const visibleRows = boundaryRows.slice(0, MAX_TABLE_ROWS);
    for (const evidence of visibleRows) {
      const row = element('tr', `click-row row-${evidence.verdict}`);
      if (evidence.attributed) row.classList.add('row-attributed');

      const pairCell = element('td', 'pair-cell');
      const locate = element('button', 'pair-link', evidence.pairLabel);
      locate.type = 'button';
      locate.dataset.locatePair = String(evidence.i);
      locate.title = '把选区定位到这一对附近的共同帧段';
      pairCell.appendChild(locate);
      row.appendChild(pairCell);

      row.appendChild(element('td', 'boundary-cell', evidence.boundary
        ? `块 #${evidence.blockIndex}（第 ${evidence.boundaryStart} 帧起步）`
        : '非块界'));
      row.appendChild(deltaCell(evidence.compressed, report.threshold));
      row.appendChild(deltaCell(evidence.original, report.threshold));
      row.appendChild(deltaCell(evidence.control, report.threshold));
      row.appendChild(verdictCell(evidence));
      row.appendChild(auditCell(evidence));
      bodyEl.appendChild(row);
    }
    if (boundaryRows.length > MAX_TABLE_ROWS) {
      const row = element('tr');
      const cell = element('td', 'empty-state');
      cell.colSpan = 7;
      cell.textContent = `本选区共有 ${boundaryRows.length} 处块界，表格按帧序仅显示前 ${MAX_TABLE_ROWS} 行；缩小拖动选区或提高最小可报告变化量即可聚焦其余接头。`;
      row.appendChild(cell);
      bodyEl.appendChild(row);
    }
  }

  function renderStatus() {
    if (!analysis) { statusEl.textContent = ''; return; }
    if (!analysis.available) {
      statusEl.dataset.kind = 'warn';
      statusEl.textContent = `当前只打开了压缩件（${analysis.frames} 帧 · 块长 ${analysis.blockFrames}），没有同源单声道 PCM 原声：压缩试听照常可用，但无法做“块界预测器重启”归因。请导入与该压缩件同采样率、同样帧数的单声道 16 位 PCM WAV（或直接导入原始 WAV 后编码）。`;
      return;
    }
    if (!scope) return;
    if (scope.status === 'insufficient') {
      statusEl.dataset.kind = 'error';
      const frameText = scope.frameCount === 1
        ? `只框进第 ${scope.begin} 帧这一个真实样帧`
        : `只框进 ${scope.frameCount} 个样帧`;
      statusEl.textContent = `证据不足：选区 [${scope.begin}, ${scope.end}) ${frameText}，没有完整的相邻样帧对；指出异常至少需要一对两个都有真实值的相邻帧。请拖动选区覆盖至少两个相邻样帧；不会用填充值或从选区起点重新编码补证。`;
      return;
    }
    statusEl.dataset.kind = scope.attributed.length ? 'hit' : 'ok';
    const attrLabels = scope.attributed.map(e => e.pairLabel).join('、') || '无';
    const sourceLabels = scope.sourceChanges.map(e => e.pairLabel).join('、') || '无';
    const quietCount = scope.quietBoundaries.length;
    let text = `共同时间轴共 ${report.frames} 帧（第 0–${report.frames - 1} 帧，尾部按原声实际长度）；选区 [${scope.begin}, ${scope.end}) 含 ${scope.frameCount} 帧、${scope.pairCount} 个相邻对，其中块界 ${scope.boundaryRows.length} 处：归因重启 ${scope.attributed.length}、原声突变排除 ${scope.sourceChanges.length}、未达阈值 ${quietCount}。`
      + ` 归因于预测器重启的异常：${attrLabels}（最小可报告变化量 ${report.threshold}）；原声同处本身有突变、只核对不标记：${sourceLabels}。`
      + ' 证据绑定绝对帧号，拖动后共同保留的位置给出相同证据与判断。';
    if (scope.otherRows.length > 0) {
      text += ` 另有 ${scope.otherRows.length} 对非块界相邻样帧的压缩跳变达到阈值，属于块内编码或原瞬态，不在接头归因范围内。`;
    }
    statusEl.textContent = text;
  }

  function notableMarkers() {
    return (report?.junctions ?? []).filter(e => e.verdict === 'restart-click' || e.verdict === 'source-change');
  }

  function renderAll() {
    renderTable();
    renderStatus();
    playOriginalButton.disabled = !analysis.available;
    playControlButton.disabled = !analysis.available;
    strip.draw(analysis, selection, notableMarkers());
  }

  function setSession(next, initialSelection) {
    session = next;
    analysis = analyzeSession(next);
    selection = initialSelection ? { ...initialSelection } : { begin: 0, end: next.file.frames };
    if (pairFileInput) {
      pairFileInput.disabled = Boolean(next.source);
      pairFileInput.title = next.source
        ? '当前会话已包含同源原声；如需为另一个 DAB 配对，请先用左侧打开该 DAB。'
        : '选择与当前 DAB 同采样率、同样帧数的单声道 16 位 PCM WAV。';
    }
    rescan();
    renderAll();
  }

  function updateSelection(begin, end) {
    selection = { begin, end };
    if (analysis?.available && report) {
      scope = scopeSelection(report, begin, end);
    } else {
      scope = {
        begin, end, frameCount: end - begin, pairCount: Math.max(0, end - begin - 1),
        status: end - begin >= 2 ? 'ok' : 'insufficient',
        rows: [], junctionRows: [], otherRows: [], boundaryRows: [],
        attributed: [], sourceChanges: [], quietBoundaries: [],
      };
    }
    renderTable();
    renderStatus();
    strip.draw(analysis, selection, notableMarkers());
  }

  async function playTrack(trackKey, begin, end) {
    const track = analysis?.[trackKey]?.float ?? analysis?.comp?.float;
    if (!track) throw new Error('该试听轨不可用。');
    await player.play(track.subarray(begin, end), analysis.rate);
  }

  playCompButton.addEventListener('click', () => reportFailure(() => playTrack('comp', selection.begin, selection.end)));
  playOriginalButton.addEventListener('click', () => reportFailure(() => playTrack('original', selection.begin, selection.end)));
  playControlButton.addEventListener('click', () => reportFailure(() => playTrack('control', selection.begin, selection.end)));

  thresholdInput.addEventListener('input', () => {
    if (!analysis?.available) return;
    const value = Number(thresholdInput.value);
    if (!Number.isFinite(value) || value < 1) return;
    report = scanDiagnosis(analysis, currentThreshold());
    scope = scopeSelection(report, selection.begin, selection.end);
    renderTable();
    renderStatus();
    strip.draw(analysis, selection, notableMarkers());
  });

  bodyEl.addEventListener('click', event => {
    const locate = event.target.closest('[data-locate-pair]');
    if (locate) {
      const i = Number(locate.dataset.locatePair);
      const radius = Math.max(128, Math.floor(report.blockFrames / 2));
      const context = pairContext(i, report.frames, radius);
      requestRange?.(context.begin, context.end);
      return;
    }
    const audit = event.target.closest('[data-audit-track]');
    if (audit) {
      const trackKey = audit.dataset.auditTrack;
      const i = Number(audit.dataset.pair);
      if (trackKey !== 'comp' && !analysis.available) return;
      reportFailure(async () => {
        const radius = Math.max(128, Math.floor(report.blockFrames / 2));
        const context = pairContext(i, report.frames, radius);
        await playTrack(trackKey, context.begin, context.end);
      });
    }
  });

  return { setSession, updateSelection };
}
