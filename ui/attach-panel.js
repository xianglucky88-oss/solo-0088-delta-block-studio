import { byId, node } from './dom.js';
import { download } from './download.js';
import { createAttachmentDesk } from '../domain/attachment-desk.js';

// 附件制作 + 多件装入/取下面板。currentRestoration() 返回当前主会话的
// openRestoration 运行时；onChanged() 在装入或取下后通知 app 重绘试听结果。
export function initAttachPanel({ currentRestoration, onChanged }) {
  const desk = createAttachmentDesk();
  let prepared = null;

  const status = byId('attach-status');
  function setStatus(message, failed = false) {
    status.textContent = message;
    status.dataset.failed = String(failed);
  }

  function addRangeRow(begin = '', end = '') {
    const row = node('div', '', { className: 'range-row' });
    const start = document.createElement('input');
    start.type = 'number';
    start.min = '0';
    start.placeholder = '起点帧（含）';
    start.className = 'range-begin';
    start.value = begin;
    const finish = document.createElement('input');
    finish.type = 'number';
    finish.min = '1';
    finish.placeholder = '终点帧（不含）';
    finish.className = 'range-end';
    finish.value = end;
    const remove = node('button', '删除区间', { type: 'button', className: 'range-remove' });
    remove.onclick = () => row.remove();
    row.append(start, document.createTextNode(' → '), finish, remove);
    byId('mk-ranges').append(row);
  }

  function collectRanges() {
    return [...byId('mk-ranges').querySelectorAll('.range-row')].map((row) => ({
      begin: row.querySelector('.range-begin').valueAsNumber,
      end: row.querySelector('.range-end').valueAsNumber,
    }));
  }

  function renderList() {
    const container = byId('attach-list');
    const covered = byId('attach-covered');
    container.replaceChildren();
    const restoration = currentRestoration();
    if (!restoration) {
      container.textContent = '请先用上方“WAV 或 DAB”选择器打开这份 DAB。';
      covered.textContent = '';
      return;
    }
    const items = restoration.list();
    covered.textContent = `已装 ${items.length} 件附件，覆盖 ${restoration.coveredCount()} / ${restoration.file.frames} 帧；DAB 单独打开仍可试听。`;
    if (items.length === 0) {
      container.textContent = '尚未装入附件。选择 .dap 附件（可多选）即可恢复保护区。';
      return;
    }
    const table = node('table');
    const head = node('tr');
    for (const label of ['附件', '实际字节', '保护区间 [起点,终点)', '操作']) head.append(node('th', label));
    table.append(head);
    for (const item of items) {
      const row = node('tr');
      row.append(node('td', item.id), node('td', String(item.size)));
      row.append(node('td', item.intervals.map((iv) => `[${iv.begin}, ${iv.end})`).join(' ')));
      const action = node('td');
      const removeButton = node('button', '取下', { type: 'button' });
      removeButton.onclick = () => {
        try {
          restoration.remove(item.uid);
          renderList();
          onChanged?.();
          setStatus(`已取下 ${item.id}；其他附件覆盖到的样值仍然保留。`);
        } catch (error) {
          setStatus(error.message, true);
        }
      };
      action.append(removeButton);
      row.append(action);
      table.append(row);
    }
    container.append(table);
  }

  byId('mk-add-range').onclick = () => addRangeRow();
  addRangeRow();

  byId('mk-make').onclick = async () => {
    try {
      const dabFile = byId('mk-dab').files[0];
      const wavFile = byId('mk-wav').files[0];
      if (!dabFile || !wavFile) throw new Error('制件需要同时选择旧 DAB 和配套原始 WAV。');
      const limit = byId('mk-limit').valueAsNumber;
      const [dab, wav] = await Promise.all([dabFile.arrayBuffer(), wavFile.arrayBuffer()]);
      const made = desk.prepare({ dab, wav, ranges: collectRanges(), limit });
      prepared = made;
      byId('mk-download').hidden = false;
      byId('mk-install-current').hidden = false;
      setStatus(`附件已制好：实际交付 ${made.size} 字节（上限 ${limit}），含 ${made.intervals.length} 个区间；内容指纹 ${made.fingerprint.slice(0, 16)}。可下载 .dap 交付，或直接装入当前打开的 DAB。`);
    } catch (error) {
      const kept = desk.lastPrepared;
      setStatus(
        `${error.message}${kept ? ` 上次已备好的附件仍可下载/取用（${kept.size} 字节）。` : ''}`,
        true,
      );
    }
  };

  byId('mk-download').onclick = () => {
    if (!prepared) return;
    download(`dab-restore-attachment-${prepared.size}b.dap`, prepared.bytes, 'application/octet-stream');
  };

  byId('mk-install-current').onclick = () => {
    try {
      const restoration = currentRestoration();
      if (!restoration) throw new Error('请先在上方主选择器打开与该附件配套的 DAB。');
      const record = restoration.install(prepared.bytes);
      renderList();
      onChanged?.();
      setStatus(`已把刚制好的 ${record.id} 装入当前 DAB，保护区已还原为原始 16 位样值。`);
    } catch (error) {
      setStatus(error.message, true);
    }
  };

  byId('load-attach').onchange = async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length === 0) return;
    const restoration = currentRestoration();
    if (!restoration) {
      setStatus('请先用上方“WAV 或 DAB”选择器打开要配套的 DAB，再装入附件。', true);
      return;
    }
    let succeeded = 0;
    const failures = [];
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        restoration.install(buffer);
        succeeded++;
      } catch (error) {
        failures.push(`${file.name}：${error.message}`);
      }
    }
    renderList();
    onChanged?.();
    if (failures.length) {
      setStatus(`成功装入 ${succeeded} 件；${failures.length} 件被拒绝且未影响当前版本：\n${failures.join('\n')}`, true);
    } else {
      setStatus(`已装入 ${succeeded} 件附件；重叠样值已逐样核对。`);
    }
  };

  renderList();
  return { refresh: renderList };
}
