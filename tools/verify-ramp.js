import assert from 'node:assert/strict';
import { encode } from '../domain/encode.js';
import { openBlocks } from '../domain/open-blocks.js';
import { decode } from '../domain/decode.js';
import { readBlock } from '../domain/read-block.js';
import { blockBytes } from '../domain/block-layout.js';
import { headerBytes } from '../domain/file-header.js';
import { bitBudget } from '../domain/bit-budget.js';
import { toPcm, fromPcm } from '../domain/pcm-scale.js';
import { modeSlope, modeDelta } from '../domain/mode-flags.js';
import { getCode, putCode } from '../domain/nibble.js';
import { advance } from '../domain/predictor.js';
import { seed } from '../domain/initial-seed.js';
import { chooseCode } from '../domain/quantizer.js';
import { rampReconstruct } from '../domain/ramp-predictor.js';
import { checksum } from '../domain/block-checksum.js';
import { writeWave } from '../domain/wave-write.js';
import { monoSource } from '../domain/mono-source.js';

const rate = 16000;
const rampTail = [32695, 32713, 32731, 32749, 32767, 32767];

function buildSource(tail) {
  const samples = new Float32Array(70);
  for (let i = 0; i < 64; i += 1) samples[i] = 0;
  for (let i = 0; i < 6; i += 1) samples[64 + i] = fromPcm(tail[i]);
  return { rate, samples };
}

// 纯旧差分路径：用既有 seed/chooseCode/advance 对一组 PCM 样值编码并实际解码。
function legacyDelta(pcmTail) {
  const floats = pcmTail.map(fromPcm);
  const state = seed(floats);
  const payload = new Uint8Array(Math.ceil((pcmTail.length - 1) / 2));
  for (let i = 1; i < pcmTail.length; i += 1) {
    const code = chooseCode(toPcm(floats[i]), state.value, state.step);
    putCode(payload, i - 1, code);
    advance(state, code);
  }
  const decoded = [state.value];
  const runner = { value: state.value, step: state.step };
  for (let frame = 1; frame < pcmTail.length; frame += 1) {
    decoded.push(advance(runner, getCode(payload, frame - 1)));
  }
  return decoded;
}

function slopeDecode(block, count) {
  const values = [block.value];
  for (let frame = 1; frame < count; frame += 1) {
    values.push(rampReconstruct(block.value, block.slope, frame, getCode(block.payload, frame - 1), block.stepIndex));
  }
  return values;
}

function sse(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return sum;
}

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('块长 64、70 帧（前 64 帧零，末六帧斜坡）：');
const source = buildSource(rampTail);
const buffer = encode(source, 64);
const file = openBlocks(buffer);

check('文件头声明 70 帧、块长 64，共两个块且末块为 6 帧短块', () => {
  assert.equal(file.frames, 70);
  assert.equal(file.blockFrames, 64);
  assert.equal(file.index.length, 2);
  assert.deepEqual({ start: file.index[1].start, count: file.index[1].count }, { start: 64, count: 6 });
});

check('平台块（全零）沿用原差分方式', () => {
  assert.equal(readBlock(buffer, file.index[0]).mode, modeDelta);
});

check('末块改用斜坡方式', () => {
  assert.equal(readBlock(buffer, file.index[1]).mode, modeSlope);
});

check('末块斜坡模式的实际解码 SSE 严格小于原差分编码', () => {
  const block = readBlock(buffer, file.index[1]);
  const slopeSse = sse(rampTail, slopeDecode(block, 6));
  const deltaSse = sse(rampTail, legacyDelta(rampTail));
  assert.ok(slopeSse < deltaSse, `slope ${slopeSse} 应小于 delta ${deltaSse}`);
  console.log(`    斜坡 SSE=${slopeSse}，原差分 SSE=${deltaSse}`);
});

check('斜坡解码在上边界限幅不回绕（单调不减、无负值），样值与原六帧一致', () => {
  const values = slopeDecode(readBlock(buffer, file.index[1]), 6);
  for (const v of values) assert.ok(v >= -32768 && v <= 32767);
  for (let i = 1; i < values.length; i += 1) assert.ok(values[i] >= values[i - 1]);
  assert.deepEqual(values, rampTail);
});

check('全文件解码样值与原始 16 位样值一致', () => {
  const all = decode(file).samples;
  assert.equal(all.length, 70);
  for (let i = 0; i < 64; i += 1) assert.equal(toPcm(all[i]), 0);
  for (let i = 0; i < 6; i += 1) assert.equal(toPcm(all[64 + i]), rampTail[i]);
});

check('从上一块结束处（帧 64）定位：只读末块、无需前一块，且与全量切片一致', () => {
  const frag = decode(file, 64, 70);
  assert.equal(frag.blocks, 1);
  const full = decode(file).samples;
  for (let i = 0; i < 6; i += 1) assert.equal(toPcm(frag.samples[i]), toPcm(full[64 + i]));
});

check('从末块中间（帧 66）定位：只读末块且样值与全量解码同位置一致', () => {
  const frag = decode(file, 66, 70);
  assert.equal(frag.blocks, 1);
  const full = decode(file).samples;
  for (let i = 0; i < 4; i += 1) assert.equal(toPcm(frag.samples[i]), toPcm(full[66 + i]));
});

check('定位在末块起始时块首读回原始首样值 32695', () => {
  const one = decode(file, 64, 65);
  assert.equal(toPcm(one.samples[0]), 32695);
  assert.equal(readBlock(buffer, file.index[1]).value, 32695);
});

console.log('负向斜坡（每个样值换成 -1-原值，逼近下边界）：');
const negTail = rampTail.map((v) => -1 - v);
const negFile = openBlocks(encode(buildSource(negTail), 64));
const negBuffer = negFile.buffer;

check('负向末块仍选斜坡方式且 SSE 优于原差分', () => {
  const block = readBlock(negBuffer, negFile.index[1]);
  assert.equal(block.mode, modeSlope);
  const slopeSse = sse(negTail, slopeDecode(block, 6));
  const deltaSse = sse(negTail, legacyDelta(negTail));
  assert.ok(slopeSse < deltaSse, `负向 slope ${slopeSse} 应小于 delta ${deltaSse}`);
  console.log(`    斜坡 SSE=${slopeSse}，原差分 SSE=${deltaSse}`);
});

check('负向斜坡在下边界限幅不回绕（单调不增、无正值回绕），样值正确', () => {
  const values = slopeDecode(readBlock(negBuffer, negFile.index[1]), 6);
  for (const v of values) assert.ok(v >= -32768 && v <= 32767);
  for (let i = 1; i < values.length; i += 1) assert.ok(values[i] <= values[i - 1]);
  assert.deepEqual(values, negTail);
});

check('负向素材全文件解码与原始一致', () => {
  const all = decode(negFile).samples;
  for (let i = 0; i < 6; i += 1) assert.equal(toPcm(all[64 + i]), negTail[i]);
});

console.log('修改前 64 帧再编码，末块不变：');
check('改动平台块后重编码，末块读出的六个样值不变且末块字节完全一致', () => {
  const changed = new Float32Array(source.samples);
  for (let i = 0; i < 64; i += 1) changed[i] = fromPcm((i % 7) - 3);
  const reFile = openBlocks(encode({ rate, samples: changed }, 64));
  const tailDecoded = decode(reFile, 64, 70).samples;
  for (let i = 0; i < 6; i += 1) assert.equal(toPcm(tailDecoded[i]), rampTail[i]);
  const a = new Uint8Array(buffer, file.index[1].offset, file.index[1].bytes);
  const b = new Uint8Array(reFile.buffer, reFile.index[1].offset, reFile.index[1].bytes);
  assert.deepEqual(Array.from(b), Array.from(a));
});

console.log('交付件不增大（含文件头、预测参数、短末块）：');
check('每块仍为 6 + ceil((count-1)/2) 字节，整文件与旧布局同尺寸', () => {
  const expectedSize = headerBytes + blockBytes(64) + blockBytes(6);
  assert.equal(buffer.byteLength, expectedSize);
  assert.equal(bitBudget(file).bytes, expectedSize);
});

console.log('向后兼容：既有 DAB1 文件仍按原位置读取：');
check('旧布局块（参数字为自适应步长，无斜坡位）识别为差分并正确解码', () => {
  const count = 64;
  const bytes = 16 + blockBytes(count);
  const buf = new ArrayBuffer(bytes);
  const view = new DataView(buf);
  view.setUint32(0, 0x44414231);
  view.setUint32(4, rate, true);
  view.setUint32(8, count, true);
  view.setUint16(12, 64, true);
  const off = 16;
  view.setInt16(off + 0, 0, true);
  view.setUint16(off + 2, 8, true); // 旧自适应步长
  const blockU8 = new Uint8Array(buf, off, blockBytes(count));
  view.setUint16(off + blockBytes(count) - 2, checksum(blockU8.subarray(0, -2)), true);
  const opened = openBlocks(buf);
  const blk = readBlock(buf, opened.index[0]);
  assert.equal(blk.mode, modeDelta);
  assert.equal(blk.step, 8);
  const decoded = decode(opened).samples;
  assert.equal(decoded.length, 64);
  assert.ok(decoded.every((v) => toPcm(v) === 0));
});

console.log('平局规则与平台块：');
check('全零与恒定平台块两种方式误差相同，按规则沿用原差分方式', () => {
  for (const samples of [new Float32Array(64), Float32Array.from({ length: 64 }, () => fromPcm(12345))]) {
    const f = openBlocks(encode({ rate, samples }, 64));
    assert.equal(readBlock(f.buffer, f.index[0]).mode, modeDelta);
  }
});

console.log('幅度边界限幅不回绕（整块陡坡）：');
check('越过 +32767 / -32768 的斜坡被限幅，解码值不越界也不回绕', () => {
  const up = Float32Array.from({ length: 64 }, (_, i) => fromPcm(Math.min(32767, -30000 + i * 2000)));
  const down = Float32Array.from({ length: 64 }, (_, i) => fromPcm(Math.max(-32768, 30000 - i * 2000)));
  for (const [samples, expectUp] of [[up, true], [down, false]]) {
    const f = openBlocks(encode({ rate, samples }, 64));
    const values = decode(f).samples.map(toPcm);
    assert.ok(values.every((v) => v >= -32768 && v <= 32767));
    for (let i = 1; i < values.length; i += 1) {
      if (expectUp) assert.ok(values[i] >= values[i - 1]);
      else assert.ok(values[i] <= values[i - 1]);
    }
  }
});

console.log('WAV 集成往返：');
check('斜坡素材导出 WAV 再导入重编码，末块仍为斜坡且样值不变', () => {
  const round = monoSource(writeWave(rate, [source.samples]));
  const reFile = openBlocks(encode(round, 64));
  assert.equal(readBlock(reFile.buffer, reFile.index[1]).mode, modeSlope);
  const tail = decode(reFile, 64, 70).samples;
  for (let i = 0; i < 6; i += 1) assert.equal(toPcm(tail[i]), rampTail[i]);
});

console.log(`\n全部 ${passed} 项核对通过。`);
