import { byId } from './dom.js';

// 传入 file 时把区间输入重置为该文件的可选范围；preset 可指定初始窗口
// （DABX 打开时默认给一个十几帧的短片段，而不是整条录音）。
export function rangeInputs(file, preset = null) {
  const start = byId('first'), end = byId('after');
  if (file) {
    start.value = preset?.begin ?? 0;
    end.value = preset?.end ?? file.frames;
    start.max = file.frames - 1;
    end.max = file.frames;
  }
  return [start.valueAsNumber, end.valueAsNumber];
}
