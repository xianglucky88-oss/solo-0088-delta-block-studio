export function chooseCode(value, estimate, step) {
  const delta = value-estimate;
  const magnitude=Math.min(7,Math.round(Math.abs(delta)/step));
  return magnitude | (delta < 0 && magnitude > 0 ? 8 : 0);
}
