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
  peaks(samples, width).forEach(([low, high], index) => {
    ctx.moveTo(index + .5, center * (1 - high));
    ctx.lineTo(index + .5, center * (1 - low));
  });
  ctx.stroke();
}
