import { byId } from './dom.js';
import { notice,reportFailure } from './notice.js';
import { demoSource } from '../domain/demo-source.js';
import { monoSource } from '../domain/mono-source.js';
import { audition, fromSource, openSession } from '../domain/session.js';
import { openRestoration, auditionRestored } from '../domain/restoration.js';
import { writeWave } from '../domain/wave-write.js';
import { download } from './download.js';
import { attachAudioFile } from './read-audio-file.js';
import { audioPlayer } from './player.js';
import { rangeInputs } from './frame-range.js';
import { summary } from './codec-summary.js';
import { attachExports } from './codec-files.js';
import { compareWaves } from './codec-plot.js';
import { initAttachPanel } from './attach-panel.js';

const player=audioPlayer(byId('audio'));
let session,result,name,restoration,attachPanel;

function currentAudition(begin,end) {
  return restoration
    ? auditionRestored(session,restoration,begin,end)
    : audition(session,begin,end);
}

function refreshResult() {
  if (!session) return;
  result=currentAudition(...rangeInputs());
  show();
}

function show() {
  player.clear();
  summary(session.file,result);
  compareWaves(result);
  byId('hear-original').disabled=!result.original;
  byId('recode').disabled=!session.source;
  notice(name);
}

function open(next,label) {
  session=next;
  name=label;
  restoration=openRestoration(session.file.buffer);
  rangeInputs(session.file);
  byId('block').value=session.file.blockFrames;
  result=auditionRestored(session,restoration,0,session.file.frames);
  show();
  attachPanel?.refresh();
}

const blockFrames=()=>Number(byId('block').value);
const cancel=attachAudioFile('file',(buffer,name) => {
  if (/\.dab$/i.test(name)) open(openSession(buffer),name);
  else open(fromSource(monoSource(buffer),blockFrames()),name);
});
byId('demo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(demoSource(),blockFrames()),'合成试听带'); });
byId('recode').onclick=()=>reportFailure(() => open(fromSource(session.source,blockFrames()),name));
byId('seek').onclick=()=>reportFailure(() => { result=currentAudition(...rangeInputs()); show(); });
byId('hear-original').onclick=()=>reportFailure(()=>player.play(result.original,session.file.rate));
byId('hear-decoded').onclick=()=>reportFailure(()=>player.play(result.samples,session.file.rate));
byId('export-restored').onclick=()=>reportFailure(() => {
  const samples=restoration.restoreAll();
  download('delta-restored-full.wav',writeWave(session.file.rate,[samples]),'audio/wav');
});
attachExports(()=>({ result,session }));
attachPanel=initAttachPanel({
  currentRestoration:()=>restoration,
  onChanged:refreshResult,
});
open(fromSource(demoSource(),blockFrames()),'合成试听带');
