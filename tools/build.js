import { cp, mkdir, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const publicFiles = ['index.html', 'style.css', 'ui', 'domain'];
const app = await readdir('.', { recursive: true });
const productionFiles = app.filter(path => /^(ui|domain|tools)\/.*\.js$/.test(path)).sort();
for (const path of productionFiles) {
  const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
await mkdir('dist', { recursive: true });
for (const path of publicFiles) await cp(path, `dist/${path}`, { recursive: true });
console.log(`已构建并校验 ${productionFiles.length} 个 JavaScript 模块。`);
