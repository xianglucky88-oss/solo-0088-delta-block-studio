import { peaks } from '../domain/envelope.js';

const BAND_COLOR = Object.freeze({
  filled: 'rgba(255, 159, 151, 0.22)',
  uncertain: 'rgba(178, 150, 255, 0.20)',
});

function drawBands(ctx, canvas, range) {
  if (!range || !Array.isArray(range.regions) || !range.samplesLength) return;
  const { width, height } = canvas;
  const span = range.end - range.begin;
  for (const region of range.regions) {
    const color = BAND_COLOR[region.kind];
    if (!color) continue;
    const x0 = (region.start - range.begin) / span * width;
    const x1 = (region.end - range.begin) / span * width;
    ctx.fillStyle = color;
    ctx.fillRect(x0, 0, Math.max(1, x1 - x0), height);
  }
}

export function waveform(canvas, samples, color, range = null) {
  const { width, height } = canvas;
  const center = height / 2;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  drawBands(ctx, canvas, range ? { ...range, samplesLength: samples.length } : null);
  ctx.beginPath();
  ctx.strokeStyle = '#697f91';
  ctx.moveTo(0, center);
  ctx.lineTo(width, center);
  ctx.stroke();
  ctx.beginPath();
  ctx.strokeStyle = color;
  peaks(samples, width).forEach(([low, high], index) => {
    ctx.moveTo(index + .5, center * (1 - high));
    ctx.lineTo(index + .5, center * (1 - low));
  });
  ctx.stroke();
}
