import { peaks } from '../domain/envelope.js';

// 总览样帧条：绘制整段压缩波形、压缩块界、诊断标记与当前选区。
// 指针拖动产生 [begin,end) 绝对帧选区；单击（未拖动）只选一个样帧，
// 由上层给出“证据不足”说明。所有坐标映射都基于整段真实帧长度。

const COLORS = {
  background: '#0d111a',
  center: 'rgba(105,127,145,.55)',
  wave: '#e8ae72',
  boundary: 'rgba(159,174,195,.4)',
  boundaryLabel: '#8fa0b6',
  selectionFill: 'rgba(250,195,150,.16)',
  selectionEdge: '#fac396',
  label: '#d7deea',
  restart: '#ff7a66',
  source: '#7fb6ff',
  inner: '#e8ae72',
};

export function createSelectionStrip(canvas, { onCommit } = {}) {
  const ctx = canvas.getContext('2d');
  const width = canvas.width;
  const height = canvas.height;
  const mid = height / 2;
  let analysis = null;
  let selection = { begin: 0, end: 0 };
  let markers = [];
  let drag = null;
  let frameRequest = 0;
  let latestPointer = null;

  function contentBox() {
    const rect = canvas.getBoundingClientRect();
    // 画布带 1px 边框且全局 box-sizing:border-box；坐标映射以内容盒为准。
    return {
      left: rect.left + (canvas.clientLeft || 0),
      width: canvas.clientWidth || rect.width || 1,
    };
  }

  function clientToCanvasX(clientX) {
    const box = contentBox();
    return ((clientX - box.left) / Math.max(1, box.width)) * width;
  }

  function frameAt(clientX) {
    const x = clientToCanvasX(clientX);
    const frame = Math.floor((x / width) * analysis.frames);
    return Math.max(0, Math.min(analysis.frames - 1, frame));
  }

  function xOfFrame(frame) {
    return (frame / analysis.frames) * width;
  }

  function drawWave(samples, color) {
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    peaks(samples, width).forEach(([low, high], column) => {
      ctx.moveTo(column + 0.5, mid * (1 - high));
      ctx.lineTo(column + 0.5, mid * (1 - low));
    });
    ctx.stroke();
  }

  function drawBoundaryLines() {
    ctx.strokeStyle = COLORS.boundary;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [start] of analysis.boundaryStarts) {
      if (start >= analysis.frames) continue;
      const x = xOfFrame(start);
      ctx.moveTo(x, 8);
      ctx.lineTo(x, height - 18);
    }
    ctx.stroke();
  }

  function drawBoundaryLabels() {
    if (analysis.frames > 600) return;
    ctx.fillStyle = COLORS.boundaryLabel;
    ctx.font = '10px system-ui, sans-serif';
    for (const [start, info] of analysis.boundaryStarts) {
      if (start >= analysis.frames) continue;
      const x = xOfFrame(start);
      ctx.textAlign = x > width - 40 ? 'right' : 'left';
      ctx.fillText(`块${info.blockIndex}@${start}`, x + (ctx.textAlign === 'right' ? -3 : 3), 12);
    }
  }

  function drawMarker(evidence) {
    const x = xOfFrame(evidence.j);
    const y = 26;
    if (evidence.verdict === 'restart-click') {
      ctx.fillStyle = COLORS.restart;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.fill();
    } else if (evidence.verdict === 'source-change') {
      ctx.strokeStyle = COLORS.source;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.stroke();
    } else if (evidence.verdict === 'intra-block-jump') {
      ctx.fillStyle = COLORS.inner;
      ctx.beginPath();
      ctx.arc(x, y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (analysis.frames <= 256 && evidence.verdict !== 'quiet') {
      ctx.fillStyle = evidence.verdict === 'restart-click' ? COLORS.restart : COLORS.source;
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      const labelX = Math.max(34, Math.min(width - 34, x));
      ctx.fillText(`${evidence.i}→${evidence.j}`, labelX, y + 22);
    }
  }

  // 长素材可能有成千上万个标记：高密度时退化为按颜色批量绘制的小点。
  function drawMarkers(markerList) {
    if (markerList.length <= 300) {
      for (const evidence of markerList) drawMarker(evidence);
      return;
    }
    const groups = new Map([[COLORS.restart, []], [COLORS.source, []], [COLORS.inner, []]]);
    for (const evidence of markerList) {
      const color = evidence.verdict === 'restart-click' ? COLORS.restart
        : evidence.verdict === 'source-change' ? COLORS.source : COLORS.inner;
      groups.get(color).push(xOfFrame(evidence.j));
    }
    for (const [color, xs] of groups) {
      ctx.fillStyle = color;
      for (const x of xs) ctx.fillRect(x - 1, 24, 2, 4);
    }
  }

  function drawSelection() {
    if (!selection || selection.end <= selection.begin) return;
    const x0 = xOfFrame(selection.begin);
    const x1 = xOfFrame(Math.min(analysis.frames, selection.end));
    ctx.fillStyle = COLORS.selectionFill;
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), height);
    ctx.strokeStyle = COLORS.selectionEdge;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x0, 0); ctx.lineTo(x0, height);
    ctx.moveTo(x1, 0); ctx.lineTo(x1, height);
    ctx.stroke();
    ctx.fillStyle = COLORS.label;
    ctx.font = '11px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(String(selection.begin), x0 + 3, height - 5);
    ctx.textAlign = 'right';
    ctx.fillText(String(selection.end), x1 - 3, height - 5);
  }

  function draw(nextAnalysis, nextSelection, nextMarkers) {
    if (!nextAnalysis) return;
    analysis = nextAnalysis;
    selection = nextSelection || { begin: 0, end: analysis.frames };
    markers = nextMarkers || [];
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = COLORS.background;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = COLORS.center;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(width, mid);
    ctx.stroke();

    drawWave(analysis.comp.float, COLORS.wave);

    drawBoundaryLines();
    drawBoundaryLabels();
    drawMarkers(markers);
    drawSelection();
  }

  function flushDragCommit() {
    frameRequest = 0;
    if (!drag || !latestPointer) return;
    const anchorFrame = frameAt(drag.anchorClientX);
    const currentFrame = frameAt(latestPointer.clientX);
    const begin = Math.min(anchorFrame, currentFrame);
    const end = Math.min(analysis.frames, Math.max(anchorFrame, currentFrame) + 1);
    onCommit?.({ begin, end });
  }

  canvas.addEventListener('pointerdown', event => {
    if (!analysis) return;
    canvas.setPointerCapture?.(event.pointerId);
    drag = { pointerId: event.pointerId, anchorClientX: event.clientX, moved: false };
    latestPointer = { clientX: event.clientX };
    event.preventDefault();
  });

  canvas.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    latestPointer = { clientX: event.clientX };
    if (Math.abs(clientToCanvasX(event.clientX) - clientToCanvasX(drag.anchorClientX)) > 3) {
      drag.moved = true;
    }
    if (!frameRequest) frameRequest = requestAnimationFrame(flushDragCommit);
  });

  function finishDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    if (frameRequest) { cancelAnimationFrame(frameRequest); frameRequest = 0; }
    if (!drag.moved && event) {
      const frame = frameAt(event.clientX);
      onCommit?.({ begin: frame, end: Math.min(analysis.frames, frame + 1) });
    } else {
      latestPointer = event ? { clientX: event.clientX } : latestPointer;
      flushDragCommit();
    }
    drag = null;
    latestPointer = null;
  }

  canvas.addEventListener('pointerup', finishDrag);
  canvas.addEventListener('pointercancel', () => {
    if (frameRequest) cancelAnimationFrame(frameRequest);
    frameRequest = 0;
    drag = null;
    latestPointer = null;
  });

  return { draw };
}
