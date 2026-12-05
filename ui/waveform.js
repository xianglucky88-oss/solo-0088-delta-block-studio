import { peaks } from '../domain/envelope.js';

export function waveform(canvas, samples, color) {
  const { width, height } = canvas;
  const center = height / 2;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.beginPath();
  ctx.strokeStyle = '#697f91';
  ctx.moveTo(0, center);
  ctx.lineTo(width, center);
  ctx.stroke();
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  peaks(samples, width).forEach(([low, high], index) => {
    ctx.moveTo(index + .5, center * (1 - high));
    ctx.lineTo(index + .5, center * (1 - low));
  });
  ctx.stroke();
}

// 双声道：上下两条泳道分别绘制始终对应的左/右声道，颜色固定区分。
export function waveformChannels(canvas, tracks, colors = ['#e8ae72', '#87b6e8'], labels = ['L', 'R']) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  const laneHeight = height / tracks.length;
  ctx.font = '10px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  tracks.forEach((samples, lane) => {
    const top = lane * laneHeight;
    const center = top + laneHeight / 2;
    const half = laneHeight / 2 - 3;
    ctx.strokeStyle = '#697f91';
    ctx.beginPath();
    ctx.moveTo(0, center);
    ctx.lineTo(width, center);
    ctx.stroke();
    ctx.fillStyle = colors[lane] ?? '#e8ae72';
    ctx.fillText(labels[lane] ?? String(lane + 1), 4, top + 2);
    ctx.strokeStyle = colors[lane] ?? '#e8ae72';
    ctx.lineWidth = 1;
    ctx.beginPath();
    peaks(samples, width).forEach(([low, high], index) => {
      ctx.moveTo(index + .5, center - high * half);
      ctx.lineTo(index + .5, center - low * half);
    });
    ctx.stroke();
  });
}

export function waveformResult(canvas, result, color = '#e8ae72') {
  if (result?.left && result?.right) {
    waveformChannels(canvas, [result.left, result.right]);
  } else {
    waveform(canvas, result?.samples ?? result, color);
  }
}
