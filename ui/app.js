import { byId } from './dom.js';
import { notice,reportFailure } from './notice.js';
import { demoSource } from '../domain/demo-source.js';
import { monoSource } from '../domain/mono-source.js';
import { audition, fromSource, openSession } from '../domain/session.js';
import { rescueOpen, readRescueRange } from '../domain/rescue.js';
import { buildRescueCase } from '../domain/rescue-sample.js';
import { writeWave } from '../domain/wave-write.js';
import { download } from './download.js';
import { attachAudioFile } from './read-audio-file.js';
import { audioPlayer } from './player.js';
import { resetRangeInputs, readRangeInputs } from './frame-range.js';
import { summary } from './codec-summary.js';
import { attachExports } from './codec-files.js';
import { compareWaves } from './codec-plot.js';
import { renderRescueReport, hideRescueReport } from './rescue-panel.js';

const player=audioPlayer(byId('audio'));
const rescueRoot=byId('rescue-report');
let session,result,name;

const rescueHandlers={
  playFragment(fragment) {
    return reportFailure(() => player.play(fragment.samples,session.rescue.rate));
  },
  exportFragment(fragment) {
    const wav=writeWave(session.rescue.rate,[fragment.samples]);
    download(`rescue-fragment-${fragment.id.toLowerCase()}.wav`,wav,'audio/wav');
  },
};

function show() {
  player.clear();
  summary(session.file,result);
  compareWaves(result);
  byId('hear-original').disabled=!result.original;
  byId('recode').disabled=!session.source;
  if (session.rescue && result.rescueRange) renderRescueReport(rescueRoot,session.rescue,result.rescueRange,rescueHandlers);
  else hideRescueReport(rescueRoot);
  notice(name);
}

function open(next,label) {
  const samples=audition(next,0,next.file.frames);
  session=next;
  name=label;
  resetRangeInputs(session.file);
  byId('block').value=session.file.blockFrames;
  result=samples;
  show();
}

function openRescue(rescue,label) {
  const range=readRescueRange(rescue,0,rescue.frames);
  session={ file:rescue, source:null, rescue };
  name=label;
  resetRangeInputs(rescue);
  byId('block').value=rescue.blockFrames;
  result={ samples:range.samples, blocks:range.blocks, quality:null, rescueRange:range };
  show();
}

const blockFrames=()=>Number(byId('block').value);
const rescueEnabled=()=>byId('rescue-mode').checked;
const cancel=attachAudioFile('file',(buffer,name) => {
  if (!/\.dab$/i.test(name)) {
    open(fromSource(monoSource(buffer),blockFrames()),name);
    return;
  }
  if (rescueEnabled()) {
    openRescue(rescueOpen(buffer),`抢救打开：${name}`);
    return;
  }
  // 默认严格路径：坏文件照常拒绝，并提示可显式切换抢救模式；不替换当前会话。
  try {
    open(openSession(buffer),name);
  } catch (error) {
    notice(`${error.message} 严格打开已拒绝该坏文件；勾选“抢救模式”后重新选择，可把单独验证的好块保留在原帧位并补齐确认坏块。`,true);
  }
});
byId('demo').onclick=()=>reportFailure(() => { cancel(); open(fromSource(demoSource(),blockFrames()),'合成试听带'); });
byId('rescue-demo').onclick=()=>reportFailure(() => {
  const sample=buildRescueCase('middle-block');
  openRescue(rescueOpen(sample.buffer),`抢救演示 · ${sample.name}`);
});
byId('rescue-length-demo').onclick=()=>reportFailure(() => {
  const sample=buildRescueCase('length-gap');
  openRescue(rescueOpen(sample.buffer),`抢救演示 · ${sample.name}`);
});
byId('recode').onclick=()=>reportFailure(() => open(fromSource(session.source,blockFrames()),name));
byId('seek').onclick=()=>reportFailure(() => {
  const [begin,end]=readRangeInputs();
  if (session.rescue) {
    const range=readRescueRange(session.rescue,begin,end);
    result={ samples:range.samples, blocks:range.blocks, quality:null, rescueRange:range };
  } else {
    result=audition(session,begin,end);
  }
  show();
});
byId('hear-original').onclick=()=>reportFailure(()=>player.play(result.original,session.file.rate));
byId('hear-decoded').onclick=()=>reportFailure(()=>player.play(result.samples,session.file.rate));
attachExports(()=>({ result,session }));
open(fromSource(demoSource(),blockFrames()),'合成试听带');
