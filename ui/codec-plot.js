import { byId } from './dom.js';
import { waveformResult } from './waveform.js';

export function compareWaves(result) {
  waveformResult(byId('decoded-wave'), result, '#e8ae72');
  byId('original-panel').hidden = !result.original;
  if (result.original) {
    // 单声道时 result.original 是 Float32Array；立体声时是 {left,right,tracks}。
    waveformResult(byId('original-wave'), result.original.tracks ? result.original : { samples: result.original }, '#87daca');
  }
}
