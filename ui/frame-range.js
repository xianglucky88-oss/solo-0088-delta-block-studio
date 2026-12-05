import { byId } from './dom.js';

// 打开文件后把区间输入框重置为完整时间轴并设置合法边界。
export function resetRangeInputs(file) {
  const start=byId('first'), end=byId('after');
  if (file) {
    start.value=0;
    end.value=file.frames;
    start.min=0;
    start.max=file.frames-1;
    end.min=1;
    end.max=file.frames;
  }
}

// 读取用户当前填写的起始帧与不含的结束帧；非法值交由领域层 interval 拒绝。
export function readRangeInputs() {
  return [byId('first').valueAsNumber,byId('after').valueAsNumber];
}

// 兼容旧调用：带 file 时初始化默认区间并返回默认值。
export function rangeInputs(file) {
  resetRangeInputs(file);
  return readRangeInputs();
}
