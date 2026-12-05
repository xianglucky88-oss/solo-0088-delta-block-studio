import { byId } from './dom.js';
import { notice,reportFailure } from './notice.js';
import { demoSource } from '../domain/demo-source.js';
import { monoSource } from '../domain/mono-source.js';
import { audition, fromSource, openSession } from '../domain/session.js';
import { attachAudioFile } from './read-audio-file.js';
import { audioPlayer } from './player.js';
import { rangeInputs } from './frame-range.js';
import { summary } from './codec-summary.js';
import { attachExports } from './codec-files.js';
import { compareWaves } from './codec-plot.js';
import { attachBudgetPanel } from './budget-panel.js';

const player=audioPlayer(byId('audio'));
let session,result,name;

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
  const cap=byId('cap-bytes');
  if (cap && !cap.value) cap.value=session.file.buffer.byteLength;
  result=samples;
  show();
}

const blockFrames=()=>Number(byId('block').value);
const cancel=attachAudioFile('file',(buffer,name) => {
  if (/\.dab$/i.test(name)) open(openSession(buffer),name);
  else open(fromSource(monoSource(buffer),blockFrames()),name);
});
byId('demo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(demoSource(),blockFrames()),'合成试听带'); });
byId('recode').onclick=()=>reportFailure(() => open(fromSource(session.source,blockFrames()),name));
byId('seek').onclick=()=>reportFailure(() => { result=audition(session,...rangeInputs()); show(); });
byId('hear-original').onclick=()=>reportFailure(()=>player.play(result.original,session.file.rate));
byId('hear-decoded').onclick=()=>reportFailure(()=>player.play(result.samples,session.file.rate));
attachExports(()=>({ result,session }));
attachBudgetPanel({ getSession:()=>session, getBlockFrames:blockFrames, applySession:open });
open(fromSource(demoSource(),blockFrames()),'合成试听带');
