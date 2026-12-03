import { readBlock } from './read-block.js';
import { fromPcm } from './pcm-scale.js';
import { getCode } from './nibble.js';
import { advance } from './predictor.js';

export function decodeBlock(buffer,record,begin,end,destination) {
  const state=readBlock(buffer,record);
  const after=Math.min(record.count,end-record.start);
  const start=Math.max(0,begin-record.start);
  for (let frame=0; frame<after; frame++) {
    const value=frame===0 ? state.value : advance(state,getCode(state.payload,frame-1));
    if (frame>=start) destination[record.start+frame-begin]=fromPcm(value);
  }
}
