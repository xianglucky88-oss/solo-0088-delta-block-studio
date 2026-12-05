import { readBlock } from './read-block.js';
import { fromPcm } from './pcm-scale.js';
import { getCodeWidth } from './nibble.js';
import { advance } from './predictor.js';
import { decodePrecisionDelta } from './precision.js';
import { PRECISION_4 } from './precision.js';

export function decodeBlock(buffer,record,begin,end,destination) {
  const state=readBlock(buffer,record);
  const bits=state.bits ?? 4;
  const precision = bits === 4 ? PRECISION_4 : { bits, signBit: 1 << (bits-1), maxMagnitude: (1 << (bits-1))-1 };
  const after=Math.min(record.count,end-record.start);
  const start=Math.max(0,begin-record.start);
  for (let frame=0; frame<after; frame++) {
    const value=frame===0 ? state.value : (bits===4 ? advance(state,getCodeWidth(state.payload,frame-1,bits))
      : decodePrecisionDelta(state,getCodeWidth(state.payload,frame-1,bits),precision));
    if (frame>=start) destination[record.start+frame-begin]=fromPcm(value);
  }
}
