import { scaleStep } from './step-law.js';

export function advance(state, code) {
  const magnitude=code & 7;
  const delta=state.step * magnitude * (code & 8 ? -1 : 1);
  state.value=Math.min(32767, Math.max(-32768, state.value+delta));
  state.step=scaleStep(state.step,magnitude);
  return state.value;
}
