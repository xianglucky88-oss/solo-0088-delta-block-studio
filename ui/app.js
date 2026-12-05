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
import { createClickDiagnosis } from './click-diagnosis.js';
import { clickFixtureSource, CLICK_FIXTURE } from '../domain/click-fixture.js';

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
  const range=rangeInputs(session.file);
  byId('block').value=session.file.blockFrames;
  result=samples;
  show();
  click.setSession(session,{begin:range[0],end:range[1]});
}

const blockFrames=()=>Number(byId('block').value);
const cancel=attachAudioFile('file',(buffer,name) => {
  if (/\.dab$/i.test(name)) open(openSession(buffer),name);
  else open(fromSource(monoSource(buffer),blockFrames()),name);
});
// 已打开的压缩件可以单独配对同时间轴的原始单声道 WAV；
// 配对只建立引用，诊断读取原压缩字节，绝不重新编码或改写成品。
attachAudioFile('click-pair-file',(buffer,name) => {
  const paired=openSession(session.file.buffer,monoSource(buffer));
  open(paired,`当前压缩件配对原声：${name}`);
});
byId('demo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(demoSource(),blockFrames()),'合成试听带'); });
byId('recode').onclick=()=>reportFailure(() => open(fromSource(session.source,blockFrames()),name));

function commitRange(begin,end) {
  byId('first').value=begin;
  byId('after').value=end;
  result=audition(session,begin,end);
  show();
  click.updateSelection(begin,end);
}

byId('seek').onclick=()=>reportFailure(() => commitRange(byId('first').valueAsNumber,byId('after').valueAsNumber));
for (const id of ['first','after']) {
  byId(id).addEventListener('change',()=>reportFailure(() =>
    commitRange(byId('first').valueAsNumber,byId('after').valueAsNumber)));
}

const click=createClickDiagnosis({
  player,
  requestRange:(begin,end)=>reportFailure(()=>commitRange(begin,end)),
});

byId('click-fixture').onclick=()=>reportFailure(() => {
  byId('click-threshold').value=String(CLICK_FIXTURE.minChange);
  open(fromSource(clickFixtureSource(),CLICK_FIXTURE.blockFrames),
    `193 帧接头核对素材（第 63–191 帧=${CLICK_FIXTURE.pcmLevel}，块长 ${CLICK_FIXTURE.blockFrames}，阈值 ${CLICK_FIXTURE.minChange}）`);
});

byId('hear-original').onclick=()=>reportFailure(()=>player.play(result.original,session.file.rate));
byId('hear-decoded').onclick=()=>reportFailure(()=>player.play(result.samples,session.file.rate));
attachExports(()=>({ result,session }));
open(fromSource(demoSource(),blockFrames()),'合成试听带');
