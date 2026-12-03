export const maxStep = 8192;
export const minStep = 8;

export function scaleStep(step, magnitude) {
  const factor = [7,7,8,9,10,12,14,16][magnitude];
  return Math.min(maxStep,Math.max(minStep,Math.floor((step * factor + 4) / 8)));
}
