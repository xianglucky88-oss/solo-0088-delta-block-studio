import test from 'node:test';
import assert from 'node:assert/strict';
import {
  haarMidSideFrame,
  haarLeftRightFrame,
  haarMidSide,
  haarLeftRight,
  wideMidSideFrame,
  wideLeftRightFrame,
  encodeComponents,
  decodeComponents,
} from '../domain/mid-side.js';
import { normalizeRepresentation, representationFromTag } from '../domain/representation.js';
import { encodeStereo, chooseSegmentMode } from '../domain/stereo-encode.js';
import { openStereoBlocks } from '../domain/stereo-open.js';
import { decodeStereo, decodeChannel } from '../domain/stereo-decode.js';
import { encode } from '../domain/encode.js';
import { decode } from '../domain/decode.js';
import { openBlocks, openBlocks as openBlocksGeneric } from '../domain/open-blocks.js';
import { fromSource, audition } from '../domain/session.js';
import { stereoSource } from '../domain/stereo-source.js';
import { monoSource } from '../domain/mono-source.js';
import { writeWave } from '../domain/wave-write.js';
import { encode as encodeMono } from '../domain/encode.js';
import { demoSource, stereoDemoSource } from '../domain/demo-source.js';
import { bitBudget } from '../domain/bit-budget.js';

const RATE = 16000;

// 确定性伪随机轨（规范化浮点，范围约 [-0.8,0.8]）。
function toneTrack(frames, freq, amp, seed = 1) {
  let state = seed >>> 0;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return Float32Array.from({ length: frames }, (_, i) => {
    const t = i / RATE;
    return amp * Math.sin(2 * Math.PI * freq * t + 0.7 * Math.sin(2 * Math.PI * 0.3 * t))
      + (random() - 0.5) * amp * 0.05;
  });
}

function stereoFixture(segments, blockFrames = 256) {
  // segments: 数组，每项 { mode? 内容由 kind 决定, kind }
  const frames = segments.length * blockFrames;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  segments.forEach((seg, s) => {
    for (let i = 0; i < blockFrames; i++) {
      const f = s * blockFrames + i;
      const t = f / RATE;
      const a = 0.6 * Math.sin(2 * Math.PI * (180 + s * 37) * t);
      if (seg.kind === 'same') { left[f] = a; right[f] = a; }
      else if (seg.kind === 'anti') { left[f] = a; right[f] = -a; }
      else if (seg.kind === 'independent') {
        left[f] = 0.5 * Math.sin(2 * Math.PI * 220 * t);
        right[f] = 0.5 * Math.sin(2 * Math.PI * 466 * t);
      } else if (seg.kind === 'extreme-anti') {
        left[f] = 1; right[f] = -1;
      } else if (seg.kind === 'extreme-same') {
        left[f] = -1; right[f] = -1;
      }
    }
  });
  return { rate: RATE, channels: 2, tracks: [left, right], left, right, frames };
}

test('表示变换覆盖整个 Int16 PCM 范围且反相高峰不被削平', () => {
  // 题目点名的极端组合：L=+32767, R=-32768（浮点 1/-1 经 toPcm 所得）。
  const wide = wideMidSideFrame(32767, -32768);
  assert.equal(wide.side, 65535); // 宽中间域保留了单声道满幅两倍的差值
  assert.equal(wide.mid, -1);
  const wideBack = wideLeftRightFrame(wide.mid, wide.side);
  assert.equal(wideBack.left, 32767);
  assert.equal(wideBack.right, -32768);

  const haar = haarMidSideFrame(32767, -32768);
  assert.deepEqual(haar, { mid: -1, side: 32767 }); // 组件仍在 Int16 内，未裁剪
  const back = haarLeftRightFrame(haar.mid, haar.side);
  assert.equal(back.right, -32768); // 反相负峰原样回到右声道
  assert.ok(Math.abs(back.left - 32767) <= 1); // 取整 Haar 至多 1 LSB 损失

  // 边界值笛卡尔积 + 随机对：Haar 组件永不越出 Int16，逆变换右声道恒等。
  const boundary = [-32768, -32767, -2, -1, 0, 1, 2, 32766, 32767];
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed % 65536) - 32768; };
  const pairs = [];
  for (const l of boundary) for (const r of boundary) pairs.push([l, r]);
  for (let i = 0; i < 20000; i++) pairs.push([rnd(), rnd()]);
  for (const [l, r] of pairs) {
    const m = haarMidSideFrame(l, r);
    assert.ok(m.mid >= -32768 && m.mid <= 32767, `mid 越界 ${m.mid}`);
    assert.ok(m.side >= -32768 && m.side <= 32767, `side 越界 ${m.side} (L=${l},R=${r})`);
    const restored = haarLeftRightFrame(m.mid, m.side);
    assert.equal(restored.right, r, `右声道不恒等 L=${l} R=${r}`);
    assert.ok(restored.left === l || restored.left === l - 1, `左声道 Haar 还原异常 ${l} -> ${restored.left}`);
  }

  // 数组形式与逐帧一致。
  const L = Int32Array.from([32767, -32768, 0]);
  const R = Int32Array.from([-32768, 32767, 0]);
  const ms = haarMidSide(L, R);
  assert.deepEqual(Array.from(ms.mid), [-1, -1, 0]);
  assert.deepEqual(Array.from(ms.side), [32767, -32768, 0]);
  const raw = haarLeftRight(ms.mid, ms.side);
  assert.deepEqual(Array.from(raw.right), [-32768, 32767, 0]);
  assert.deepEqual(Array.from(raw.left), [32766, -32769, 0]); // 取整边界的 ±1 级
  // 管线逆变换收敛回合法 PCM16：极端负峰恢复为 -32768 而非越界。
  const restored = decodeComponents(ms.mid, ms.side, 'ms');
  assert.deepEqual(Array.from(restored.left), [32766, -32768, 0]);
  assert.deepEqual(Array.from(restored.right), [-32768, 32767, 0]);
});

test('表示标记规范化与未知标记拒绝', () => {
  assert.equal(normalizeRepresentation('lr'), 'lr');
  assert.equal(normalizeRepresentation('M/S'), 'ms');
  assert.equal(normalizeRepresentation(1), 'ms');
  assert.equal(representationFromTag(0), 'lr');
  assert.equal(representationFromTag(1), 'ms');
  assert.throws(() => representationFromTag(7), /无法解码的声道表示/);
  assert.throws(() => normalizeRepresentation('dolby'), /无法识别的声道表示/);
});

test('强制 MS 编码极端反相段：端到端不削顶且右声道保持满幅', () => {
  const src = stereoFixture([{ kind: 'extreme-anti' }], 64);
  const buffer = encodeStereo(src, 64, { mode: 'ms' });
  const file = openStereoBlocks(buffer);
  assert.equal(file.format, 'dab2');
  assert.equal(file.channels, 2);
  assert.equal(file.index[0].mode, 'ms');
  const decoded = decodeStereo(file);
  // 浮点约定下 1.0 对应整数 32767，-1.0 对应 -32768。
  const refLeft = 32767 / 32768;
  assert.equal(decoded.right[0], -1); // 种子帧精确恢复 -32768
  assert.ok(Math.abs(decoded.left[0] - refLeft) <= 1 / 32768 + 1e-9); // Haar 至多 1 LSB
  // 整段常量：MS 组件为常量，差分码全零，重构逐帧稳定且不削顶。
  for (let i = 0; i < 64; i++) {
    assert.equal(decoded.right[i], -1);
    assert.ok(Math.abs(decoded.left[i] - refLeft) <= 1 / 32768 + 1e-9);
    assert.ok(decoded.left[i] > 0.999);
  }
});

test('自动按段选择：相同/反相段选 MS，显式计划与统一模式生效', () => {
  const same = stereoFixture([{ kind: 'same' }, { kind: 'same' }], 256);
  const autoSame = openBlocks(encodeStereo(same, 256, { mode: 'auto' }));
  assert.deepEqual(autoSame.index.map(s => s.mode), ['ms', 'ms']);

  const anti = stereoFixture([{ kind: 'anti' }, { kind: 'anti' }], 256);
  const autoAnti = openBlocks(encodeStereo(anti, 256)); // 默认即 auto
  assert.deepEqual(autoAnti.index.map(s => s.mode), ['ms', 'ms']);

  const mixed = stereoFixture([{ kind: 'same' }, { kind: 'anti' }, { kind: 'independent' }, { kind: 'same' }], 256);
  const forcedLr = openBlocks(encodeStereo(mixed, 256, { mode: 'lr' }));
  assert.deepEqual(forcedLr.index.map(s => s.mode), ['lr', 'lr', 'lr', 'lr']);
  const forcedMs = openBlocks(encodeStereo(mixed, 256, { mode: 'ms' }));
  assert.deepEqual(forcedMs.index.map(s => s.mode), ['ms', 'ms', 'ms', 'ms']);

  const planned = openBlocks(encodeStereo(mixed, 256, { plan: ['lr', 'ms', 'lr', 'ms'] }));
  assert.deepEqual(planned.index.map(s => s.mode), ['lr', 'ms', 'lr', 'ms']);

  const calls = [];
  const callback = openBlocks(encodeStereo(mixed, 256, {
    plan: (record, ctx) => { calls.push({ start: record.start, count: record.count, l: ctx.left.length }); return record.start % 512 === 0 ? 'lr' : 'ms'; },
  }));
  assert.deepEqual(callback.index.map(s => s.mode), ['lr', 'ms', 'lr', 'ms']);
  assert.equal(calls[0].start, 0);
  assert.equal(calls[0].count, 256);
  assert.equal(calls[0].l, 256);

  // chooseSegmentMode 对完全相关内容给出 MS。
  const l = toneTrack(256, 200, 0.7);
  assert.equal(chooseSegmentMode(l, l), 'ms');
  const antiL = l;
  const antiR = Float32Array.from(l, v => -v);
  assert.equal(chooseSegmentMode(antiL, antiR), 'ms');
});

test('跨表示切换的区间/单声道/切换后样帧解码与整段完全一致', () => {
  const src = stereoFixture([
    { kind: 'same' },
    { kind: 'anti' },
    { kind: 'independent' },
    { kind: 'same' },
  ], 256);
  const plan = ['lr', 'ms', 'lr', 'ms'];
  const file = openBlocks(encodeStereo(src, 256, { plan }));
  assert.deepEqual(file.index.map(s => s.mode), plan);
  const full = decodeStereo(file);

  const windows = [
    [0, 256], [0, 1024], [251, 273],          // 跨块边界的经典窗口
    [256 * 1 + 17, 256 * 3],                  // 从 ms 段内部开始
    [256 * 2 + 33, 256 * 4],                  // 从 lr->ms 切换后的第 33 帧
    [256 * 3 + 7, 1024],                       // 从最后一个 ms 段内部到结尾
    [100, 900], [300, 700], [1, 1023],
  ];
  for (const [begin, end] of windows) {
    const part = decodeStereo(file, begin, end);
    assert.equal(part.left.length, end - begin);
    assert.equal(part.right.length, end - begin);
    assert.deepEqual(part.left, full.left.slice(begin, end), `左声道窗口 ${begin},${end}`);
    assert.deepEqual(part.right, full.right.slice(begin, end), `右声道窗口 ${begin},${end}`);
    const rightOnly = decodeChannel(file, 'right', begin, end);
    assert.deepEqual(rightOnly, full.right.slice(begin, end), `仅右声道 ${begin},${end}`);
    const leftOnly = decodeChannel(file, 0, begin, end);
    assert.deepEqual(leftOnly, full.left.slice(begin, end), `仅左声道 ${begin},${end}`);
    // 通用 decode 分派结果一致。
    const generic = decode(file, begin, end);
    assert.deepEqual(generic.right, full.right.slice(begin, end));
  }

  // 时间轴不变：整段解码帧数与源一致，且同帧对应（误差为允许的量化误差）。
  assert.equal(full.left.length, src.frames);
  assert.equal(full.right.length, src.frames);
  const q = audition({ source: src, file }, 0, src.frames).quality;
  assert.ok(q.rms < 0.05, `整体 RMS 过大 ${q.rms}`);
  assert.ok(q.left.rms < 0.05 && q.right.rms < 0.05);
});

test('内置立体声演示带：全量与切片逐值一致且质量良好', () => {
  const src = stereoDemoSource();
  const session = fromSource(src, 256, { mode: 'auto' });
  const file = session.file;
  assert.equal(file.format, 'dab2');
  assert.equal(file.frames, src.frames);
  assert.equal(file.index.length, Math.ceil(src.frames / 256));
  assert.equal(file.index[0].mode, 'ms');   // 完全相同段
  assert.equal(file.index[8].mode, 'ms');   // 明显反相段
  const full = decodeStereo(file);
  const begin = 256 * 8 + 17; // 从反相段切换后某个样帧开始
  const end = 256 * 12;
  const part = decodeStereo(file, begin, end);
  assert.deepEqual(part.right, full.right.slice(begin, end));
  assert.deepEqual(decodeChannel(file, 'R', begin, end), full.right.slice(begin, end));
  const aud = audition(session, 3000, 16000);
  assert.equal(aud.original.right.length, 13000);
  assert.ok(aud.quality.rms < 0.02, `演示带 RMS ${aud.quality.rms}`);
  // 极端反相段（第 24 段起点）右声道保持满幅附近，未被削平。
  const k = 256 * 24;
  assert.ok(full.right[k] < -0.9, `极端反相右峰被削：${full.right[k]}`);
  assert.ok(Math.abs(full.right[k] - src.right[k]) < 0.02);
});

test('容器拒绝无法解码的表示与缺失配对块', () => {
  const src = stereoFixture([{ kind: 'same' }, { kind: 'anti' }, { kind: 'independent' }], 256);
  const buffer = encodeStereo(src, 256, { plan: ['ms', 'lr', 'ms'] });
  const file = openBlocksGeneric(buffer); // 正常容器可打开
  assert.equal(file.index.length, 3);

  // 未知表示标记。
  const badTag = buffer.slice(0);
  new Uint8Array(badTag)[file.index[1].tagOffset] = 9;
  assert.throws(() => openBlocksGeneric(badTag), /无法解码的声道表示/);
  assert.throws(() => openStereoBlocks(badTag), /无法解码的声道表示/);

  // 标记越界（255）同样拒绝。
  const badTag2 = buffer.slice(0);
  new Uint8Array(badTag2)[file.index[2].tagOffset] = 255;
  assert.throws(() => openBlocksGeneric(badTag2), /表示/);

  // 缺失配对块：删掉最后一段的 B 组件块。
  const last = file.index.at(-1);
  const missingPair = buffer.slice(0, buffer.byteLength - last.b.bytes);
  assert.throws(() => openBlocksGeneric(missingPair), /长度|配对/);

  // 任意截断也必须拒绝，而不是读出误配区间。
  assert.throws(() => openBlocksGeneric(buffer.slice(0, buffer.byteLength - 1)), /长度|配对|校验/);
  assert.throws(() => openBlocksGeneric(buffer.slice(0, 8)), /DAB/);
  assert.throws(() => openBlocksGeneric(new ArrayBuffer(0)), /DAB/);

  // 配对块校验和损坏定位到段。
  const badChecksum = buffer.slice(0);
  new Uint8Array(badChecksum)[file.index[0].a.offset + 4] ^= 0x01;
  assert.throws(() => openBlocksGeneric(badChecksum), /校验/);
});

test('DAB1 原有单声道音块仍按原声道读取且旧流程不变', () => {
  const source = demoSource();
  const buffer1 = encodeMono(source, 256);
  const buffer2 = encodeMono(source, 256);
  assert.ok(Buffer.from(buffer1).equals(Buffer.from(buffer2))); // 确定性码流
  const file = openBlocksGeneric(buffer1);
  assert.equal(file.format, 'dab1');
  assert.equal(file.channels, 1);
  assert.equal(file.index.length, 126);
  const full = decode(file);
  assert.equal(full.samples.length, source.samples.length);
  const fragment = decode(file, 251, 273);
  assert.equal(fragment.blocks, 2);
  assert.deepEqual(fragment.samples, full.samples.slice(251, 273));

  // 旧 demo 的关键边界。
  const seedResult = decode(file, 256 * 20, 256 * 20 + 1);
  assert.ok(Math.abs(seedResult.samples[0] - source.samples[256 * 20]) < 1 / 32768);
  const tail = decode(file, file.frames - 2, file.frames);
  assert.equal(tail.blocks, 1);
  assert.deepEqual(tail.samples, full.samples.slice(-2));

  // monoSource 继续拒绝双声道 WAV；stereoSource 接受双声道、拒绝单声道。
  const stereoWav = writeWave(RATE, [source.samples, source.samples]);
  assert.throws(() => monoSource(stereoWav), /单声道/);
  const loadedStereo = stereoSource(stereoWav);
  assert.equal(loadedStereo.channels, 2);
  assert.equal(loadedStereo.left.length, source.samples.length);
  const monoWav = writeWave(RATE, [source.samples]);
  assert.equal(monoSource(monoWav).samples.length, source.samples.length);
  assert.throws(() => stereoSource(monoWav), /立体声/);
});

test('通用 encode/fromSource 按素材形态分派 DAB2，预算与 WAV 导出可用', () => {
  const src = stereoFixture([{ kind: 'independent' }, { kind: 'same' }], 128);
  const buffer = encode(src, 128); // 不传 options：默认自动
  const file = openBlocksGeneric(buffer);
  assert.equal(file.format, 'dab2');
  assert.equal(file.blockFrames, 128);
  const budget = bitBudget(file);
  assert.equal(budget.channels, 2);
  assert.equal(budget.blocks, 4); // 2 段 × 2 配对块
  assert.ok(budget.ratio > 1);

  const session = fromSource(src, 128);
  assert.equal(session.file.format, 'dab2');
  const aud = audition(session, 0, src.frames);
  assert.ok(aud.quality);
  // 导出双声道 WAV 并可被 stereoSource 读回，左右长度一致。
  const wav = writeWave(session.file.rate, [aud.left, aud.right]);
  const reloaded = stereoSource(wav);
  assert.equal(reloaded.left.length, aud.left.length);
  assert.equal(reloaded.right.length, aud.right.length);
  // 单声道导出路径仍为一轨。
  const monoSession = fromSource(demoSource(), 256);
  const monoAud = audition(monoSession, 3001, 7400);
  const monoWav = writeWave(monoSession.file.rate, [monoAud.samples]);
  assert.equal(monoSource(monoWav).samples.length, 4399);
});

test('空区间与非法范围仍被拒绝', () => {
  const src = stereoFixture([{ kind: 'same' }], 64);
  const file = openBlocksGeneric(encodeStereo(src, 64));
  assert.throws(() => decodeStereo(file, 10, 10), /样帧范围/);
  assert.throws(() => decodeStereo(file, -1, 10), /样帧范围/);
  assert.throws(() => decodeStereo(file, 0, 1000), /样帧范围/);
});

test('LR/MS 组件逆变换保持声道身份（通道顺序不随表示改变）', () => {
  const l = Float32Array.from({ length: 128 }, (_, i) => Math.sin(i * 0.3) * 0.9);
  const r = Float32Array.from({ length: 128 }, (_, i) => Math.cos(i * 0.21) * 0.8);
  const Li = Int32Array.from(l, v => Math.round(v * 32768));
  const Ri = Int32Array.from(r, v => Math.round(v * 32768));
  for (const mode of ['lr', 'ms']) {
    const components = encodeComponents(Li, Ri, mode);
    const restored = decodeComponents(components.a, components.b, mode);
    if (mode === 'lr') {
      assert.deepEqual(restored.left, Li);
      assert.deepEqual(restored.right, Ri);
    } else {
      // Haar 逆变换后右轨逐帧等于原 R（取整 Haar 的非对称性质），左轨至多 1 LSB。
      for (let i = 0; i < Li.length; i++) {
        assert.equal(restored.right[i], Ri[i]);
        assert.ok(Math.abs(restored.left[i] - Li[i]) <= 1);
      }
    }
  }
});
