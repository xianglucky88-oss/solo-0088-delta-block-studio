#!/usr/bin/env node
// 运行题目指定的 DAB 恢复附件验收场景，打印逐项结果与产物目录。
// 用法：node tools/attach-check.js [--no-artifacts]

import { runAttachScenario } from './attach-scenario.js';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const noArtifacts = process.argv.includes('--no-artifacts');

const report = runAttachScenario({ artifactsDir: noArtifacts ? null : join(root, 'verify', 'artifacts') });

console.log('DAB 恢复附件验收场景全部断言通过。');
for (const item of report.checks) {
  console.log(`  ✓ ${item.name}`);
}
console.log('\n关键尺寸：', JSON.stringify(report.sizes, null, 2));
console.log('关键帧：', JSON.stringify(report.keyFrames, null, 2));
if (!noArtifacts) {
  console.log(`\n核对用 DAB/WAV/附件与 check-report.json 已写入：${join(root, 'verify', 'artifacts')}`);
}
