function paragraph(text, className) {
  const element = document.createElement('p');
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function list(items, className) {
  const element = document.createElement('ul');
  element.className = `rescue-list ${className}`;
  for (const item of items) {
    const li = document.createElement('li');
    li.className = className;
    li.textContent = item;
    element.append(li);
  }
  return element;
}

/**
 * 渲染抢救报告：确认补齐范围、不确定范围、可单独交付的重同步片段，
 * 以及当前试听区间内“真静音 / 补的静音 / 不确定”的帧数区分。
 */
export function renderRescueReport(root, rescue, range, handlers) {
  root.hidden = false;
  root.replaceChildren();

  const heading = document.createElement('h2');
  heading.textContent = '抢救报告';
  root.append(heading);

  const badge = document.createElement('span');
  badge.className = `rescue-badge ${rescue.lengthDamaged ? 'badge-length' : rescue.fills.length ? 'badge-bad' : 'badge-ok'}`;
  badge.textContent = rescue.lengthDamaged
    ? '长度损坏：后段仅作独立片段交付，不平移上轴'
    : rescue.fills.length
      ? `中段坏块：${rescue.fills.length} 个确认块已按等长静音补齐`
      : '文件完好：全部音块单独验证通过';
  root.append(badge);

  const fillFrames = rescue.fills.reduce((sum, fill) => sum + fill.frames, 0);
  root.append(paragraph(
    `${rescue.rate} Hz · 声明 ${rescue.frames} 样帧 · 块长 ${rescue.blockFrames} · 布局 ${rescue.expectedSize} B / 实际 ${rescue.actualLength} B。`
    + `单独验证好块 ${rescue.verifiedBlockCount}/${rescue.index.length}；补齐 ${rescue.fills.length} 块共 ${fillFrames} 帧；`
    + `长度错位未定位 ${rescue.uncertainRanges.length} 段。`,
    'rescue-meta',
  ));

  if (rescue.fills.length) {
    root.append(list(rescue.fills.map((fill) =>
      `补静音 · 块 #${fill.index}：原样帧 ${fill.start}–${fill.end}（${fill.frames} 帧等长）｜${fill.reason}`), 'mark-fill'));
  }

  if (rescue.uncertainRanges.length) {
    root.append(list(rescue.uncertainRanges.map((range) =>
      `不确定范围：原样帧 ${range.start}–${range.end}（${range.frames} 帧，涉及块 ${range.indices.map((i) => `#${i}`).join('、')}）｜${range.reason} 该范围帧位置无法证明，未补静音、未把后段平移入轴。`), 'mark-uncertain'));
  }

  if (rescue.fragments.length) {
    const fragmentHeading = document.createElement('h3');
    fragmentHeading.textContent = `可单独确认的后段片段（${rescue.fragments.length}，位置均未证明）`;
    root.append(fragmentHeading);
    for (const fragment of rescue.fragments) {
      const box = document.createElement('div');
      box.className = 'fragment';
      box.append(paragraph(
        `${fragment.id}：${fragment.frames} 帧 · ${fragment.blockCount} 个校验通过块 · 字节偏移 ${fragment.offset} · `
        + '原时间轴样帧位置无法证明，只作为独立片段交付。',
        'fragment-desc',
      ));
      const play = document.createElement('button');
      play.type = 'button';
      play.textContent = '试听该片段';
      play.onclick = () => handlers.playFragment(fragment);
      const exportButton = document.createElement('button');
      exportButton.type = 'button';
      exportButton.textContent = '导出片段 WAV';
      exportButton.onclick = () => handlers.exportFragment(fragment);
      box.append(play, exportButton);
      root.append(box);
    }
  }

  if (range) {
    const counts = range.counts;
    root.append(paragraph(
      `当前区间 ${range.begin}–${range.end}：已验证 ${counts.verified} 帧`
      + `（其中录音自带真静音 ${counts.trueSilence} 帧）· 补的静音 ${counts.filled} 帧 · 位置不确定 ${counts.uncertain} 帧。`,
      'rescue-marks-line',
    ));
  }

  root.append(paragraph(
    '区分方式：波形红带是按确认坏块等长补入的静音；紫带是长度损坏后位置不确定的零占位；'
    + '无带波形来自校验通过的好块，其中值为零的部分是录音本身的真静音。导出区间 WAV 时会同时下载出处清单 JSON。',
    'rescue-legend',
  ));
}

export function hideRescueReport(root) {
  root.hidden = true;
  root.replaceChildren();
}
