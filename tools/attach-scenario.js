// 题目指定的验收场景：8 kHz / 4101 帧 / 块长 1024 的分段恒定素材。
// 被 tools/attach-check.js 直接运行，也被 tools/demo.js 的 attach 场景复用。
// 任何断言失败都会以非零状态退出。

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWave } from '../domain/wave-write.js';
import { encode } from '../domain/encode.js';
import { monoSource } from '../domain/mono-source.js';
import { decode } from '../domain/decode.js';
import { openBlocks } from '../domain/open-blocks.js';
import { toPcm } from '../domain/pcm-scale.js';
import { fnv1a64 } from '../domain/hash.js';
import { makeAttachment, AttachmentLimitError } from '../domain/attachment-make.js';
import { createAttachmentDesk } from '../domain/attachment-desk.js';
import { openRestoration, AttachmentConflictError } from '../domain/restoration.js';
import { parseAttachment, serializeAttachment, toArrayBuffer } from '../domain/attach-format.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

export const SCENARIO = { rate: 8000, frames: 4101, blockFrames: 1024, blockFirst: [100, 200, 300, 400, 500] };

export function buildSpecMaterial() {
  const { rate, frames, blockFrames, blockFirst } = SCENARIO;
  const pcm = new Int16Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    const block = Math.floor(frame / blockFrames);
    const blockStart = block * blockFrames;
    pcm[frame] = frame === blockStart ? blockFirst[block] : blockFirst[block] + 1;
  }
  return { rate, frames, blockFrames, pcm };
}

export function wavFromPcm(rate, pcm) {
  return writeWave(rate, [Float32Array.from(pcm, (value) => value / 32768)]);
}

function ints(floatSamples, frames) {
  const count = frames ?? floatSamples.length;
  return Array.from({ length: count }, (_, i) => toPcm(floatSamples[i]));
}

export function runAttachScenario(options = {}) {
  const artifactsDir = Object.prototype.hasOwnProperty.call(options, 'artifactsDir')
    ? options.artifactsDir
    : join(projectRoot, 'verify', 'artifacts');
  const checks = [];
  const check = (name, detail) => checks.push(detail === undefined ? { name } : { name, detail });
  const artifacts = new Map();
  const keep = (fileName, bytes) => artifacts.set(fileName, bytes);

  const { rate, frames, blockFrames, pcm } = buildSpecMaterial();
  assert.equal(rate, 8000);
  assert.equal(frames, 4101);
  assert.equal(blockFrames, 1024);
  assert.deepEqual(
    [pcm[0], pcm[1023], pcm[1024], pcm[1025], pcm[2048], pcm[3072], pcm[4096], pcm[4097], pcm[4100]],
    [100, 101, 200, 201, 300, 400, 500, 501, 501],
  );

  const wav = wavFromPcm(rate, pcm);
  const dab = encode(monoSource(wav), blockFrames);
  keep('sample-8k-4101.wav', wav);
  keep('sample-8k-4101.dab', dab);

  // 旧 DAB 单独解码的基线：当前差分方式把每块量化成首样值常量。
  const dabFile = openBlocks(dab);
  const dabFull = decode(dabFile);
  const dabPcm = (frame) => toPcm(dabFull.samples[frame]);
  assert.deepEqual([1022, 1023, 1024, 1025].map(dabPcm), [100, 100, 200, 200]);
  assert.deepEqual([4096, 4097, 4098, 4099, 4100].map(dabPcm), [500, 500, 500, 500, 500]);
  check('素材生成与旧 DAB 单独试听基线', { dabBytes: dab.byteLength });

  // 第一件附件：两个可重叠区间，上限 256 字节；经制件台制备（成功才替换上次附件）。
  const ranges1 = [
    { begin: 1023, end: 2500 },
    { begin: 2400, end: 4099 },
  ];
  const desk = createAttachmentDesk();
  const a1 = desk.prepare({ dab, wav, ranges: ranges1, limit: 256 });
  assert.ok(a1.size <= 256, `第一件附件实际 ${a1.size} 字节，超过 256 上限`);
  assert.equal(desk.lastPrepared, a1);
  keep('att1-protect-1023-2500_and_2400-4099.dap', a1.bytes);
  check('第一件附件在 256 字节上限内制件成功', { actualBytes: a1.size, limit: 256, intervals: a1.intervals });

  // 落盘后“只用 DAB 加第一件重开”：从磁盘重新读取字节，模拟收件人重开。
  if (artifactsDir) {
    mkdirSync(artifactsDir, { recursive: true });
    for (const [fileName, bytes] of artifacts) writeFileSync(join(artifactsDir, fileName), Buffer.from(bytes));
  }
  const freshDab = artifactsDir ? toArrayBuffer(readFileSync(join(artifactsDir, 'sample-8k-4101.dab'))) : dab.slice(0);
  const freshA1 = artifactsDir
    ? toArrayBuffer(readFileSync(join(artifactsDir, 'att1-protect-1023-2500_and_2400-4099.dap')))
    : a1.bytes.slice(0);

  const restoration = openRestoration(freshDab);
  restoration.install(freshA1);
  const restoredAll = restoration.restoreAll();
  const restoredPcm = (frame) => toPcm(restoredAll[frame]);

  const head = [1022, 1023, 1024, 1025].map(restoredPcm);
  const tail = [4096, 4097, 4098, 4099, 4100].map(restoredPcm);
  assert.deepEqual(head, [100, 101, 200, 201], `头部关键帧不符：${head}`);
  assert.deepEqual(tail, [500, 501, 501, 500, 500], `尾部关键帧不符：${tail}`);
  check('DAB+第一件重开：1022-1025 与 4096-4100 关键帧', { frames_1022_1025: head, frames_4096_4100: tail });

  // 全帧核对：并集 [1023,4099) 内恢复原始样值，其余仍是旧 DAB 解码值。
  for (let frame = 0; frame < frames; frame++) {
    const expected = frame >= 1023 && frame < 4099 ? pcm[frame] : dabPcm(frame);
    assert.equal(restoredPcm(frame), expected, `第 ${frame} 帧还原值错误`);
  }
  assert.equal(restoration.coveredCount(), 4099 - 1023);
  check('全 4101 帧核对：保护区=原始 16 位样值，区外=旧 DAB 解码值', { coveredFrames: restoration.coveredCount() });

  // 选区直接还原/试听/下载 WAV，必须与整条还原结果截片逐样一致。
  const selection = { begin: 1020, end: 1030 };
  const selected = restoration.restoreRange(selection.begin, selection.end);
  assert.deepEqual(selected.samples, restoredAll.subarray(selection.begin, selection.end));
  const selectionWav = writeWave(rate, [selected.samples]);
  const fullRestoredWav = writeWave(rate, [restoredAll]);
  const selectionBack = monoSource(selectionWav).samples;
  const fullBack = monoSource(fullRestoredWav).samples;
  assert.deepEqual(selectionBack, fullBack.subarray(selection.begin, selection.end));
  assert.deepEqual(selectionBack, selected.samples);
  keep('restored-selection-1020-1030.wav', selectionWav);
  keep('restored-full-with-att1.wav', fullRestoredWav);
  check('选区还原 WAV 与整条还原截片逐样一致', selection);

  // 把 WAV 第 4098 帧改成 502，用同一 DAB 为 [4098,4101) 制第二件。
  // 现有差分方式对这一改动编码出的 DAB 仍逐字节相同（粗量化把 +1/+2 都吃掉），
  // 所以制件闸门通过；冲突由附件重叠逐样核对捕获。
  const pcmModified = pcm.slice();
  pcmModified[4098] = 502;
  const wavModified = wavFromPcm(rate, pcmModified);
  const reencodedModified = encode(monoSource(wavModified), blockFrames);
  assert.ok(Buffer.from(reencodedModified).equals(Buffer.from(dab)), '改样 WAV 应仍编码出同一 DAB');

  const a2Conflict = makeAttachment({ dab, wav: wavModified, ranges: [{ begin: 4098, end: 4101 }], limit: 256 });
  assert.ok(a2Conflict.size <= 256);
  keep('att2-tail-4098-4100-modified-502-CONFLICT.dap', a2Conflict.bytes);

  let conflictError = null;
  try {
    restoration.install(a2Conflict.bytes.slice(0));
    assert.fail('冲突附件应当被拒绝');
  } catch (error) {
    assert.ok(error instanceof AttachmentConflictError, `应为冲突错误，实际 ${error.name}`);
    conflictError = error;
  }
  assert.equal(conflictError.frame, 4098);
  assert.match(conflictError.message, /4098/);
  assert.equal(restoration.list().length, 1, '拒绝后已装附件数量不得变化');
  const afterReject = restoration.restoreAll();
  const afterRejectPcm = (frame) => toPcm(afterReject[frame]);
  assert.equal(afterRejectPcm(4098), 501, '冲突帧保持第一件的原值 501');
  assert.equal(afterRejectPcm(4099), 500, '被拒附件新覆盖的 4099 不得生效，仍是 DAB 值 500');
  assert.equal(afterRejectPcm(4100), 500, '被拒附件新覆盖的 4100 不得生效，仍是 DAB 值 500');
  check('改 4098=502 的附件试装：报告第一个冲突帧 4098 并整件拒绝', {
    conflictFrame: conflictError.frame,
    frame4098: afterRejectPcm(4098),
    frame4099: afterRejectPcm(4099),
    frame4100: afterRejectPcm(4100),
  });

  // 冲突附件在没有重叠的新会话里本身有效，证明拒绝来自重叠核对而非文件损坏。
  const conflictOnly = openRestoration(dab.slice(0));
  conflictOnly.install(a2Conflict.bytes.slice(0));
  assert.deepEqual(ints(conflictOnly.restoreRange(4098, 4101).samples), [502, 501, 501]);
  check('冲突附件单独装入时内容正确（502,501,501）');

  // 用原来未改的 WAV 为这三帧制件：4098 与第一件同为 501，允许重叠；4099/4100 新装。
  const a2 = makeAttachment({ dab, wav, ranges: [{ begin: 4098, end: 4101 }], limit: 256 });
  assert.ok(a2.size <= 256);
  keep('att2-tail-4098-4100-original.dap', a2.bytes);
  const a2Record = restoration.install(a2.bytes.slice(0));
  assert.equal(restoration.list().length, 2);
  const afterTwo = restoration.restoreAll();
  const afterTwoPcm = (frame) => toPcm(afterTwo[frame]);
  assert.deepEqual([4096, 4097, 4098, 4099, 4100].map(afterTwoPcm), [500, 501, 501, 501, 501]);
  for (let frame = 1023; frame < frames; frame++) assert.equal(afterTwoPcm(frame), pcm[frame], `两件叠加后第 ${frame} 帧应为原始值`);
  assert.equal(afterTwoPcm(1022), 100);
  keep('restored-full-att1+att2.wav', writeWave(rate, [afterTwo]));
  check('原 WAV 三帧附件装上：重叠同值放行，第 4099 帧为 501', {
    frames_4096_4100: [4096, 4097, 4098, 4099, 4100].map(afterTwoPcm),
    installed: restoration.list().map((item) => ({ id: item.id, size: item.size, intervals: item.intervals })),
  });

  // 单独取下第一件：1023 回到旧 DAB 解码值 100；第二件覆盖的 4098 仍为 501。
  const a1Uid = restoration.list()[0].uid;
  assert.equal(restoration.list()[0].intervals.length, 2);
  restoration.remove(a1Uid);
  assert.equal(restoration.list().length, 1);
  const afterRemoveA1 = restoration.restoreAll();
  const afterRemoveA1Pcm = (frame) => toPcm(afterRemoveA1[frame]);
  assert.equal(afterRemoveA1Pcm(1023), 100);
  assert.equal(afterRemoveA1Pcm(1024), 200);
  assert.equal(afterRemoveA1Pcm(1025), 200);
  assert.equal(afterRemoveA1Pcm(4098), 501);
  assert.equal(afterRemoveA1Pcm(4099), 501);
  assert.equal(afterRemoveA1Pcm(4100), 501);
  check('取下第一件：1023 回到 100，第二件覆盖的 4098/4099/4100 保留 501', {
    frame1023: afterRemoveA1Pcm(1023),
    frame4098: afterRemoveA1Pcm(4098),
  });
  restoration.remove(restoration.list()[0].uid);
  assert.equal(restoration.list().length, 0);
  const bareAgain = restoration.restoreAll();
  assert.equal(toPcm(bareAgain[1023]), 100);
  assert.equal(toPcm(bareAgain[4099]), 500);
  check('再取下第二件后全部回到旧 DAB 解码版本');

  // 多件交叉取下：a1+a2 后取下 a2，再装相邻的 a3，取下 a1，验证按剩余附件重建。
  const cross = openRestoration(dab.slice(0));
  cross.install(a1.bytes.slice(0));
  cross.install(a2.bytes.slice(0));
  const a2UidInCross = cross.list().find((item) => item.intervals.some((iv) => iv.begin === 4098)).uid;
  cross.remove(a2UidInCross);
  let crossSamples = cross.restoreAll();
  let crossPcm = (frame) => toPcm(crossSamples[frame]);
  assert.equal(crossPcm(4098), 501, 'a1 仍覆盖 4098');
  assert.equal(crossPcm(4099), 500, 'a2 取下后 4099 回到 DAB 值');
  const a3 = makeAttachment({ dab, wav, ranges: [{ begin: 4099, end: 4101 }], limit: 256 });
  cross.install(a3.bytes.slice(0));
  crossSamples = cross.restoreAll();
  crossPcm = (frame) => toPcm(crossSamples[frame]);
  assert.deepEqual([4098, 4099, 4100].map(crossPcm), [501, 501, 501]);
  cross.remove(cross.list()[0].uid); // 取下 a1
  crossSamples = cross.restoreAll();
  crossPcm = (frame) => toPcm(crossSamples[frame]);
  assert.equal(crossPcm(1023), 100);
  assert.equal(crossPcm(4098), 500, '只有 a1 覆盖 4098，取下后回到 DAB 值');
  assert.equal(crossPcm(4099), 501, 'a3 仍覆盖 4099');
  assert.equal(crossPcm(4100), 501, 'a3 仍覆盖 4100');
  check('多附件交叉取下后按剩余附件重建覆盖');

  // 错配 DAB：首块所有样值抬高 8 后用同规格（8k/4101/1024）编码。
  const pcmRaised = pcm.slice();
  for (let frame = 0; frame < blockFrames; frame++) pcmRaised[frame] += 8;
  const wavRaised = wavFromPcm(rate, pcmRaised);
  const dabRaised = encode(monoSource(wavRaised), blockFrames);
  assert.equal(dabRaised.byteLength, dab.byteLength);
  assert.ok(!Buffer.from(dabRaised).equals(Buffer.from(dab)), '抬高 8 的 DAB 必须与旧 DAB 字节不同');
  const raisedFile = openBlocks(dabRaised);
  assert.deepEqual([raisedFile.rate, raisedFile.frames, raisedFile.blockFrames], [rate, frames, blockFrames]);
  keep('wav-block0-plus8.wav', wavRaised);
  keep('dab-block0-plus8.dab', dabRaised);

  const wrongDab = openRestoration(dabRaised.slice(0));
  let mismatchError = null;
  try {
    wrongDab.install(a1.bytes.slice(0));
    assert.fail('异内容 DAB 应当拒绝该附件');
  } catch (error) {
    mismatchError = error;
  }
  assert.match(mismatchError.message, /不对应|指纹/);
  assert.equal(wrongDab.list().length, 0);
  const raisedOnly = wrongDab.restoreRange(0, blockFrames);
  assert.deepEqual([0, 1, 1023].map((frame) => toPcm(raisedOnly.samples[frame])), [108, 108, 108]);
  check('同采样率/帧数/块长的另一份 DAB 错配拒绝，且其单独可听', {
    rejectedBy: mismatchError.message.slice(0, 40),
    raisedDabFrames_0_1_1023: [108, 108, 108],
  });

  // 制件闸门的反方向：用 +8 DAB 配原始 WAV 必须提示换回配套素材。
  let gateError = null;
  try {
    makeAttachment({ dab: dabRaised, wav, ranges: ranges1, limit: 256 });
    assert.fail('非配套 WAV 制件应当失败');
  } catch (error) {
    gateError = error;
  }
  assert.match(gateError.message, /逐字节相同|配套/);
  // 真正配套的 +8 素材可以制件并装到 +8 DAB 上。
  const aRaised = makeAttachment({ dab: dabRaised, wav: wavRaised, ranges: [{ begin: 0, end: 4 }], limit: 256 });
  const raisedMatched = openRestoration(dabRaised.slice(0));
  raisedMatched.install(aRaised.bytes.slice(0));
  assert.deepEqual(ints(raisedMatched.restoreRange(0, 4).samples), [108, 109, 109, 109]);
  check('制件逐字节闸门：错配素材提示换回；配套 +8 素材制件/装入成功');

  // 损坏附件（翻转载荷字节）不得动到当前能听的版本。
  const corrupted = a1.bytes.slice(0);
  const corruptedBytes = new Uint8Array(corrupted);
  corruptedBytes[corrupted.byteLength - 12] ^= 0x01;
  const guarded = openRestoration(dab.slice(0));
  guarded.install(a1.bytes.slice(0));
  let corruptError = null;
  try {
    guarded.install(corrupted);
    assert.fail('损坏附件应当被拒绝');
  } catch (error) {
    corruptError = error;
  }
  assert.ok(corruptError, '损坏附件必须报错');
  assert.equal(guarded.list().length, 1);
  assert.equal(toPcm(guarded.restoreRange(1023, 1024).samples[0]), 101);
  const freshGuarded = openRestoration(dab.slice(0));
  assert.throws(() => freshGuarded.install(corrupted), /校验|损坏|DAP1/);
  assert.equal(freshGuarded.list().length, 0);
  // 截断附件同样拒绝。
  const truncated = a1.bytes.slice(0, a1.bytes.byteLength - 3);
  assert.throws(() => guarded.install(truncated), /附件|校验|长度|截断/);
  assert.equal(guarded.list().length, 1);
  assert.equal(toPcm(guarded.restoreRange(1023, 1024).samples[0]), 101);
  check('损坏/截断附件被拒绝且不影响已装附件与当前试听版本');

  // 范围无效的附件（目录声称 4090..4105，超出 4101 帧）在合并前拒绝。
  const outOfRange = serializeAttachment(
    { rate, frames, blockFrames, dabBytes: dab.byteLength, fingerprint: fnv1a64(new Uint8Array(dab)) },
    [{ begin: 4090, end: 4105, samples: new Int16Array(15).fill(7) }],
  );
  assert.throws(() => guarded.install(outOfRange), /区间|范围/);
  assert.equal(guarded.list().length, 1);
  assert.equal(toPcm(guarded.restoreRange(1023, 1024).samples[0]), 101);
  // 退化/越界区间在制件入口即被拒绝。
  assert.throws(() => makeAttachment({ dab, wav, ranges: [{ begin: 10, end: 10 }], limit: 256 }), /区间/);
  assert.throws(() => makeAttachment({ dab, wav, ranges: [{ begin: -1, end: 10 }], limit: 256 }), /区间/);
  assert.throws(() => makeAttachment({ dab, wav, ranges: [{ begin: 4090, end: 4200 }], limit: 256 }), /区间/);
  check('范围无效附件/区间被拒绝且不改动当前还原版本');

  // 零字节上限：制件失败并报告实际大小，上次已备好的第一件仍能取用。
  const deskZero = createAttachmentDesk();
  const firstPrepared = deskZero.prepare({ dab, wav, ranges: ranges1, limit: 256 });
  assert.equal(deskZero.lastPrepared, firstPrepared);
  let zeroLimitError = null;
  try {
    deskZero.prepare({ dab, wav, ranges: [{ begin: 4098, end: 4101 }], limit: 0 });
    assert.fail('零字节上限应当制件失败');
  } catch (error) {
    assert.ok(error instanceof AttachmentLimitError);
    zeroLimitError = error;
  }
  assert.equal(zeroLimitError.limit, 0);
  assert.ok(zeroLimitError.actualBytes > 0);
  assert.ok(zeroLimitError.message.includes(String(zeroLimitError.actualBytes)), '超限错误须告知实际大小');
  assert.equal(deskZero.lastPrepared, firstPrepared, '失败后上次备好的附件必须保留');
  const retained = openRestoration(dab.slice(0));
  retained.install(deskZero.lastPrepared.bytes.slice(0));
  assert.equal(toPcm(retained.restoreRange(1023, 1024).samples[0]), 101);
  assert.equal(toPcm(retained.restoreRange(4098, 4099).samples[0]), 501);
  // 普通过小上限也报告实际大小且不替换上次附件。
  let smallLimitError = null;
  try {
    makeAttachment({ dab, wav, ranges: ranges1, limit: 10 });
  } catch (error) {
    smallLimitError = error;
  }
  assert.ok(smallLimitError instanceof AttachmentLimitError);
  assert.equal(smallLimitError.actualBytes, a1.size);
  // 直接用零上限重做“第一件”：失败并报告其实际大小，台里上次备好的第一件原样保留可用。
  let zeroFirstError = null;
  try {
    desk.prepare({ dab, wav, ranges: ranges1, limit: 0 });
    assert.fail('零上限重做第一件应当失败');
  } catch (error) {
    assert.ok(error instanceof AttachmentLimitError);
    zeroFirstError = error;
  }
  assert.equal(zeroFirstError.actualBytes, a1.size);
  assert.equal(desk.lastPrepared, a1);
  const retainedFirst = openRestoration(dab.slice(0));
  retainedFirst.install(desk.lastPrepared.bytes.slice(0));
  assert.equal(toPcm(retainedFirst.restoreRange(1023, 1024).samples[0]), 101);
  // 同一输入重制的附件字节必须确定、与落盘产物一致。
  const a1Remade = makeAttachment({ dab, wav, ranges: ranges1, limit: 256 });
  assert.ok(Buffer.from(a1Remade.bytes).equals(Buffer.from(a1.bytes)), '附件容器应确定性生成');
  check('零字节/过小上限制件失败：告知实际大小，原 DAB 与上次附件仍可取用', {
    zeroLimitActualBytes: zeroLimitError.actualBytes,
    zeroLimitFirstActualBytes: zeroFirstError.actualBytes,
    firstAttachmentBytes: firstPrepared.size,
  });

  // 解析器对“从字节重开”的第一件做一次独立结构校验（与磁盘文件路径一致）。
  const reparsed = parseAttachment(a1.bytes);
  assert.equal(reparsed.meta.rate, rate);
  assert.equal(reparsed.meta.frames, frames);
  assert.equal(reparsed.meta.blockFrames, blockFrames);
  assert.equal(reparsed.intervals.length, 2);
  check('附件容器结构与指纹解析正确', {
    magic: 'DAP1',
    intervalCount: reparsed.intervals.length,
    fingerprint: reparsed.meta.fingerprint.toString(16).padStart(16, '0'),
  });

  // 落盘剩余产物与报告。
  if (artifactsDir) {
    for (const [fileName, bytes] of artifacts) writeFileSync(join(artifactsDir, fileName), Buffer.from(bytes));
    writeFileSync(join(artifactsDir, 'check-report.json'), JSON.stringify(report(), null, 2) + '\n');
  }

  return report();

  function report() {
    return {
      scenario: 'dab-restore-attachments',
      material: { rate, frames, blockFrames },
      sizes: {
        dabBytes: dab.byteLength,
        attachment1Bytes: a1.size,
        attachment2OriginalBytes: a2.size,
        attachment2ConflictBytes: a2Conflict.size,
        attachmentRaisedTailBytes: aRaised.size,
        dabRaisedBytes: dabRaised.byteLength,
      },
      keyFrames: {
        att1_reopen_1022_1025: head,
        att1_reopen_4096_4100: tail,
        att2_original_4096_4100: [4096, 4097, 4098, 4099, 4100].map(afterTwoPcm),
        removeAtt1_frame1023: afterRemoveA1Pcm(1023),
        removeAtt1_frame4098: afterRemoveA1Pcm(4098),
        conflictFrame: conflictError.frame,
        conflictReject_4099: afterRejectPcm(4099),
        raisedDab_0_1_1023: [108, 108, 108],
        zeroLimitActualBytes: zeroLimitError.actualBytes,
      },
      checks,
      checkCount: checks.length,
    };
  }
}
