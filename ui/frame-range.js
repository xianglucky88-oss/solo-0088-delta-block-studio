import { byId } from './dom.js';

export function rangeInputs(file) {
  const start=byId('first'), end=byId('after');
  if (file) {
    start.value=0;
    end.value=file.frames;
    start.max=file.frames-1;
    end.max=file.frames;
  }
  return [start.valueAsNumber,end.valueAsNumber];
}
