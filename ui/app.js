import { byId } from './dom.js';
import { notice,reportFailure } from './notice.js';
import { demoSource, stereoDemoSource } from '../domain/demo-source.js';
import { audioSource } from '../domain/input-source.js';
import { audition, fromSource, openSession } from '../domain/session.js';
import { attachAudioFile } from './read-audio-file.js';
import { audioPlayer } from './player.js';
import { rangeInputs } from './frame-range.js';
import { summary } from './codec-summary.js';
import { attachExports } from './codec-files.js';
import { compareWaves } from './codec-plot.js';

const player=audioPlayer(byId('audio'));
let session,result,name;

const blockFrames=()=>Number(byId('block').value);
const representationMode=()=>byId('representation').value;
const originalTracks=(value)=> value ? (value.tracks ?? [value]) : null;
const decodedTracks=(value)=> value.tracks ?? [value.samples];

function show() {
  player.clear();
  summary(session.file,result);
  compareWaves(result);
  byId('hear-original').disabled=!result.original;
  byId('recode').disabled=!session.source;
  notice(name);
}

function open(next,label) {
  const samples=audition(next,0,next.file.frames);
  session=next;
  name=label;
  rangeInputs(session.file);
  byId('block').value=session.file.blockFrames;
  result=samples;
  show();
}

const cancel=attachAudioFile('file',(buffer,name) => {
  if (/\.dab$/i.test(name)) open(openSession(buffer),name);
  else open(fromSource(audioSource(buffer),blockFrames(),{ mode:representationMode() }),name);
});
byId('demo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(demoSource(),blockFrames(),{ mode:representationMode() }),'单声道合成试听带'); });
byId('demo-stereo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(stereoDemoSource(),blockFrames(),{ mode:representationMode() }),'立体声合成试听带（按段 L/R·M/S）'); });
byId('recode').onclick=()=>reportFailure(() => open(fromSource(session.source,blockFrames(),{ mode:representationMode() }),name));
byId('seek').onclick=()=>reportFailure(() => { result=audition(session,...rangeInputs()); show(); });
byId('hear-original').onclick=()=>reportFailure(()=>player.play(originalTracks(result.original),session.file.rate));
byId('hear-decoded').onclick=()=>reportFailure(()=>player.play(decodedTracks(result),session.file.rate));
attachExports(()=>({ result,session }));
open(fromSource(demoSource(),blockFrames()),'合成试听带');
