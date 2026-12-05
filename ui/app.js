import { byId } from './dom.js';
import { notice, reportFailure } from './notice.js';
import { demoSource } from '../domain/demo-source.js';
import { monoSource } from '../domain/mono-source.js';
import { audition, fromSource, openSession } from '../domain/session.js';
import { openBlocks } from '../domain/open-blocks.js';
import { attachDeliveryFile } from './read-audio-file.js';
import { audioPlayer } from './player.js';
import { rangeInputs } from './frame-range.js';
import { summary } from './codec-summary.js';
import { attachExports } from './codec-files.js';
import { compareWaves } from './codec-plot.js';
import { openRangeDelivery } from '../domain/range-open.js';
import { RangeSession } from '../domain/range-session.js';
import { memoryRangeSource } from '../domain/range-source.js';
import { encodeRangeContainer } from '../domain/range-container.js';

const player = audioPlayer(byId('audio'));

// mode='strict'：原 DAB1/WAV 会话，打开即整段严格校验；
// mode='range'：DABX 字节范围交付会话，只按区间读取已核对音块。
let mode = 'strict';
let strictSession = null; // { source, file }
let rangeSession = null;  // RangeSession
let result = null;        // 最近一次成功交出的样值（失败时绝不覆盖）
let resultRate = 16000;
let lastGoodRange = null; // { begin, end }
let name = '';
let rangeFailure = null;  // 最近一次选区读取失败的定位信息
let seekGeneration = 0;
let openGeneration = 0;

const blockFrames = () => Number(byId('block').value);
const activeRate = () => (mode === 'range' ? rangeSession.delivery.rate : strictSession.file.rate);
const activeSource = () => (mode === 'range' ? rangeSession.source : strictSession.source);

const failureReasonText = {
  length: '实际编码长度与索引记录不一致',
  checksum: '音块校验和不符，内容已损坏',
  'frame-range': '音块内嵌帧范围与目录指向的时间位置不一致（属于另一时间位置的音块）',
  params: '音块预测器参数或填充位无效',
  read: '字节范围读取失败',
};

function normalizeFailure(error, requestedBegin, requestedEnd) {
  return {
    requestedBegin,
    requestedEnd,
    blockIndex: error.blockIndex ?? null,
    start: error.range?.start ?? null,
    count: error.range?.count ?? null,
    offset: error.offset ?? null,
    reasonText: failureReasonText[error.reason] ?? error.message,
    message: error.message,
  };
}

function renderVerify() {
  const status = byId('verify-status');
  const detail = byId('verify-detail');
  if (!status || !detail) return;

  if (mode === 'strict' || !rangeSession) {
    const file = strictSession?.file;
    status.dataset.state = 'whole';
    status.textContent = file
      ? `整条录音已校验：原 DAB 文件走严格打开方式，${file.index.length} 个音块在打开时已全部核对。`
      : '尚未打开录音。';
    detail.dataset.failed = 'false';
    detail.textContent = '';
    return;
  }

  const delivery = rangeSession.delivery;
  const total = delivery.records.length;
  const report = rangeSession.wholeReport;

  if (rangeFailure) {
    const f = rangeFailure;
    status.dataset.state = 'error';
    status.textContent = '当前选区读取失败：问题区间已明确标注，未用静音冒充，也未覆盖上次已证实的试听。';
    detail.dataset.failed = 'true';
    const kept = lastGoodRange
      ? ` 画面与试听按钮仍保留上一次已证实的区间：帧 ${lastGoodRange.begin}–${lastGoodRange.end}。`
      : '';
    let body;
    if (f.blockIndex == null) {
      body = `选区 ${f.requestedBegin}–${f.requestedEnd} 未执行读取：${f.message}`;
    } else {
      const blockText = `音块 #${f.blockIndex}（帧 ${f.start}–${f.start + f.count - 1}，字节偏移 ${f.offset}）`;
      body = `选区 ${f.requestedBegin}–${f.requestedEnd} 命中坏区间：${blockText}。${f.reasonText}。`;
    }
    detail.textContent = body + kept;
    return;
  }

  if (report && !report.ok) {
    const first = report.failures[0];
    status.dataset.state = 'error';
    status.textContent = `整条检查未通过：${report.failures.length}/${total} 个音块损坏；当前区间的已校验结果仍可试听。`;
    detail.dataset.failed = 'true';
    const preview = report.failures.slice(0, 3)
      .map(f => `#${f.index}（帧 ${f.start}–${f.end - 1}：${failureReasonText[f.reason] ?? f.reason}）`)
      .join('；');
    detail.textContent = `坏块区间：${preview}${report.failures.length > 3 ? ` 等 ${report.failures.length} 块` : ''}。`;
    return;
  }

  if (rangeSession.wholeVerified) {
    status.dataset.state = 'whole';
    status.textContent = `整条录音已校验：${report.verifiedCount}/${report.total} 个音块均通过帧范围、编码长度与校验和核对（帧 0–${delivery.frames}）。`;
    detail.dataset.failed = 'false';
    detail.textContent = result?.readBytes != null
      ? `最近试听 ${result.begin}–${result.end} 仅读取 ${result.readRanges.length} 段、${result.readBytes} 字节的覆盖音块。`
      : '可随时选择任意区间试听。';
    return;
  }

  if (result) {
    status.dataset.state = 'range';
    status.textContent = `当前区间已校验：帧 ${result.begin}–${result.end} 读取 ${result.blocks} 个覆盖音块并全部通过核对；整条录音尚未全检（已单独校验 ${rangeSession.verifiedCount}/${total} 块）。`;
    detail.dataset.failed = 'false';
    detail.textContent = `本次按字节范围读取 ${result.readRanges.length} 段、共 ${result.readBytes} 字节，未读取其余 ${total - result.blocks} 个音块。需要确认整条录音时请点“检查整条录音”。`;
    return;
  }

  status.dataset.state = 'idle';
  status.textContent = 'DABX 封装头与索引已核对，尚未读取音块；输入十几帧的区间后点“读取区间”。';
  detail.dataset.failed = 'false';
  detail.textContent = `索引含 ${total} 个音块，目录校验通过；打开过程只读取了头与索引。`;
}

function show() {
  player.clear();
  const file = mode === 'range' ? rangeSession.delivery : strictSession.file;
  summary(file, result);
  compareWaves(result);
  byId('hear-original').disabled = !result.original;
  byId('recode').disabled = !activeSource();
  renderVerify();
  notice(name);
}

function openStrict(next, label) {
  // 切回严格会话时，使任何在途的 DABX 打开/选区读取回调失效，避免迟到结果覆盖当前视图。
  openGeneration++;
  seekGeneration++;
  const samples = audition(next, 0, next.file.frames);
  strictSession = next;
  rangeSession = null;
  mode = 'strict';
  rangeFailure = null;
  name = label;
  rangeInputs(next.file);
  byId('block').value = next.file.blockFrames;
  result = samples;
  resultRate = next.file.rate;
  lastGoodRange = { begin: 0, end: next.file.frames };
  show();
}

// DABX 打开：头+索引已在 openRangeDelivery 内只读核对；随后只试听一个十几帧的默认短片段。
// preset 可指定初始窗口；内置样例选择素材中确有声音的位置，文件打开默认取开头 17 帧。
async function openRangeSource(source, label, reference = null, preset = null) {
  const token = ++openGeneration;
  const delivery = await openRangeDelivery(source);
  if (token !== openGeneration) return;
  const session = new RangeSession(delivery, reference);
  const presetBegin = preset?.begin ?? 0;
  const presetEnd = preset?.end ?? Math.min(17, delivery.frames);
  mode = 'range';
  rangeSession = session;
  rangeFailure = null;
  name = label;
  rangeInputs(delivery, { begin: presetBegin, end: presetEnd });
  byId('block').value = delivery.blockFrames;
  try {
    const samples = await session.audition(presetBegin, presetEnd);
    if (token !== openGeneration) return;
    result = samples;
    resultRate = delivery.rate;
    lastGoodRange = { begin: samples.begin, end: samples.end };
    show();
  } catch (error) {
    if (token !== openGeneration) return;
    // 首个短片段即命中坏块：不替换画面中上次已证实的试听，只明确标注该区间。
    rangeFailure = normalizeFailure(error, presetBegin, presetEnd);
    renderVerify();
    notice(error.message, true);
  }
}

async function loadRange(begin, end) {
  const token = ++seekGeneration;
  try {
    const samples = await rangeSession.audition(begin, end);
    if (token !== seekGeneration) return;
    result = samples;
    resultRate = rangeSession.delivery.rate;
    lastGoodRange = { begin: samples.begin, end: samples.end };
    rangeFailure = null;
    show();
  } catch (error) {
    if (token !== seekGeneration) return;
    // 关键语义：失败时不赋值 result、不重绘波形、不清空播放器。
    rangeFailure = normalizeFailure(error, begin, end);
    renderVerify();
    notice(error.message, true);
  }
}

const cancel = attachDeliveryFile('file', {
  range: (source, label) => openRangeSource(source, label),
  legacy: (buffer, label) => {
    if (/\.dab$/i.test(label)) openStrict(openSession(buffer), label);
    else openStrict(fromSource(monoSource(buffer), blockFrames()), label);
  },
});

byId('demo').onclick = () => reportFailure(() => {
  cancel();
  openStrict(fromSource(demoSource(), blockFrames()), '合成试听带');
});

byId('demo-range').onclick = () => reportFailure(async () => {
  cancel();
  const source = demoSource();
  const buffer = encodeRangeContainer(source, blockFrames());
  const label = '合成 DABX 范围样例（仅按区间读块）';
  // 演示素材在约 4160 帧后才有声音，取 5000–5017 这一 17 帧有声片段。
  await openRangeSource(memoryRangeSource(buffer, { name: 'demo-dabx' }), label, source, { begin: 5000, end: 5017 });
});

byId('recode').onclick = () => reportFailure(() => {
  const source = activeSource();
  if (!source) throw new Error('当前打开的外部范围容器没有原声参考，不能重新编码。');
  cancel();
  openStrict(fromSource(source, blockFrames()), name);
});

byId('seek').onclick = () => reportFailure(async () => {
  const [begin, end] = rangeInputs();
  if (mode === 'range' && rangeSession) {
    await loadRange(begin, end);
  } else {
    const samples = audition(strictSession, begin, end);
    result = samples;
    resultRate = strictSession.file.rate;
    lastGoodRange = { begin, end };
    show();
  }
});

byId('check-all').onclick = () => reportFailure(async () => {
  const button = byId('check-all');
  button.disabled = true;
  try {
    if (mode !== 'range' || !rangeSession) {
      // 原严格路径在打开时已逐块校验；这里再做一次完整复核。
      openBlocks(strictSession.file.buffer);
      rangeFailure = null;
      renderVerify();
      notice('整条检查通过：原 DAB 文件已按严格方式重新逐块校验。');
      return;
    }
    byId('verify-detail').dataset.failed = 'false';
    byId('verify-detail').textContent = `整条检查进行中：正在按字节范围逐块读取 0/${rangeSession.delivery.records.length}…`;
    const report = await rangeSession.checkAll(({ index, total }) => {
      byId('verify-detail').textContent = `整条检查进行中：已核对 ${index + 1}/${total} 个音块…`;
    });
    rangeFailure = null;
    renderVerify();
    if (report.ok) notice(`整条检查完成：${report.total} 个音块全部校验通过，整条录音已证实。`);
    else notice(`整条检查发现 ${report.failures.length} 个坏块，已在状态区标注首个区间；当前区间的已证实试听仍保留。`, true);
  } finally {
    button.disabled = false;
  }
});

byId('hear-original').onclick = () => reportFailure(() => player.play(result.original, resultRate));
byId('hear-decoded').onclick = () => reportFailure(() => player.play(result.samples, resultRate));

attachExports(() => ({
  mode,
  result,
  resultRate,
  strictSession,
  rangeSession,
  rangeName: /\.dabx$/i.test(name) ? name : 'delta-range.dabx',
  source: activeSource(),
}), blockFrames);

// 首屏沿用原有严格演示会话（整段可听、带参考误差）。
openStrict(fromSource(demoSource(), blockFrames()), '合成试听带');
