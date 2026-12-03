import { byId } from './dom.js';
import { waveform } from './waveform.js';

export function compareWaves(result) {
  waveform(byId('decoded-wave'),result.samples,'#e8ae72');
  byId('original-panel').hidden=!result.original;
  if (result.original) waveform(byId('original-wave'),result.original,'#87daca');
}
